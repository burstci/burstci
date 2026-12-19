import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { modeSchema } from "./environment";
import { attempt } from "./failure";
import { repositoryRoot } from "./git";
import { selectTests } from "./select/index";
import { reasonKindSchema } from "./select/reason-kinds";
import { packageChanges } from "./select/rules";
import { takeSnapshot } from "./snapshot";
import { loadLatestRecord } from "./store/index";

export type Mode = z.infer<typeof modeSchema>;

export type ModeOption = { mode: Mode; problem?: string };

export const modeOptionSchema = z
  .string()
  .optional()
  .transform((input): ModeOption => {
    const parsed = modeSchema.safeParse(input);
    if (parsed.success) return { mode: parsed.data };
    return {
      mode: "all",
      problem: `mode must be "select" or "all" (got ${JSON.stringify(input)})`,
    };
  });

const fileChangeSchema = z.object({
  filePath: z.string(),
  change: z.enum(["added", "removed", "modified"]),
});

export const planSchema = z.object({
  root: z.string(),
  project: z.string(),
  mode: modeSchema,
  modeSource: z.enum(["option", "fallback"]),
  runAll: z.boolean(),
  shouldRecord: z.boolean(),
  reason: z.string(),
  selectedTests: z.array(
    z.object({
      testFile: z.string(),
      reason: z.object({ kind: reasonKindSchema, subject: z.string() }),
    }),
  ),
  skippedTests: z.array(z.string()),
  changedFiles: z.array(z.string()),
  fileChanges: z.array(fileChangeSchema),
  changedPackages: z.array(z.string()),
  recordCommitSha: z.string().optional(),
  recordCreatedAt: z.string().optional(),
});

export type Plan = z.infer<typeof planSchema>;

const selectFromRecord = ({
  base,
  coverWholeFiles,
}: {
  base: Omit<Plan, "runAll" | "shouldRecord" | "reason">;
  coverWholeFiles: boolean;
}): { plan: Plan } => {
  const loaded = loadLatestRecord({ root: base.root, project: base.project });
  if (loaded.kind === "missing")
    return {
      plan: {
        ...base,
        runAll: true,
        shouldRecord: true,
        reason: `${loaded.reason}: running all tests to record`,
      },
    };
  const { record } = loaded;
  const { snapshot } = takeSnapshot({ root: base.root });
  const { selection } = selectTests({
    record,
    snapshot,
    root: base.root,
    coverWholeFiles,
  });
  const changedFiles = [...selection.changedFiles].sort();
  const recordCommitSha = record.commitSha;
  const changes = {
    changedFiles,
    fileChanges: changedFiles.map((filePath) => ({
      filePath,
      change: !Object.hasOwn(record.tree, filePath)
        ? ("added" as const)
        : snapshot.tree.has(filePath)
          ? ("modified" as const)
          : ("removed" as const),
    })),
    changedPackages: [
      ...packageChanges({ changedFiles: selection.changedFiles, record, snapshot })
        .changedPackageNames,
    ].sort(),
    recordCommitSha,
    recordCreatedAt: record.createdAt,
  };
  if (selection.runAll)
    return {
      plan: {
        ...base,
        ...changes,
        runAll: true,
        shouldRecord: true,
        reason: `running all tests: ${selection.reason}`,
      },
    };
  const inProject = (testFile: string) =>
    base.project === "" || testFile.startsWith(`${base.project}/`);
  return {
    plan: {
      ...base,
      ...changes,
      runAll: false,
      shouldRecord: false,
      selectedTests: [...selection.tests]
        .filter(([testFile]) => inProject(testFile))
        .map(([testFile, reason]) => ({ testFile, reason })),
      skippedTests: Object.keys(record.tests)
        .filter((testFile) => inProject(testFile) && !selection.tests.has(testFile))
        .sort(),
      reason: `only tests related to the ${changedFiles.length} files changed since record ${recordCommitSha.slice(0, 10)}`,
    },
  };
};

export const createPlan = ({
  cwd,
  projectRoot,
  coverWholeFiles = false,
  modeOption,
}: {
  cwd: string;
  projectRoot: string;
  coverWholeFiles?: boolean;
  modeOption: ModeOption;
}): { plan: Plan } => {
  const repository = attempt({ run: () => repositoryRoot({ cwd }) });
  const shared = {
    mode: modeOption.mode,
    modeSource: modeOption.problem ? ("fallback" as const) : ("option" as const),
    selectedTests: [],
    skippedTests: [],
    changedFiles: [],
    fileChanges: [],
    changedPackages: [],
  };
  if (repository.kind === "failed")
    return {
      plan: {
        ...shared,
        root: path.resolve(cwd),
        project: "",
        runAll: true,
        shouldRecord: false,
        reason: `running all tests without recording: ${path.resolve(cwd)} is not inside a git repository`,
      },
    };
  const { root } = repository.value;
  const base = {
    ...shared,
    root,
    project: path.relative(root, fs.realpathSync(projectRoot)),
  };
  if (modeOption.problem)
    return {
      plan: {
        ...base,
        runAll: true,
        shouldRecord: true,
        reason: `${modeOption.problem}: running all tests and recording`,
      },
    };
  if (base.mode === "all")
    return {
      plan: {
        ...base,
        runAll: true,
        shouldRecord: true,
        reason: "running all tests and recording",
      },
    };
  const selected = attempt({ run: () => selectFromRecord({ base, coverWholeFiles }) });
  if (selected.kind === "succeeded") return selected.value;
  return {
    plan: {
      ...base,
      runAll: true,
      shouldRecord: true,
      reason: `selection failed, running all tests: ${selected.message}`,
    },
  };
};
