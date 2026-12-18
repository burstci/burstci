import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { modeSchema } from "./environment";
import { attempt } from "./failure";
import { repositoryRoot } from "./git";
import { selectTests } from "./select/index";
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

export const planSchema = z.object({
  root: z.string(),
  project: z.string(),
  mode: modeSchema,
  runAll: z.boolean(),
  shouldRecord: z.boolean(),
  reason: z.string(),
  selectedTests: z.array(z.tuple([z.string(), z.string()])),
  skippedTests: z.array(z.string()),
  changedFiles: z.array(z.string()),
  recordCommitSha: z.string().optional(),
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
  const { selection } = selectTests({
    record,
    snapshot: takeSnapshot({ root: base.root }).snapshot,
    root: base.root,
    coverWholeFiles,
  });
  const changedFiles = [...selection.changedFiles].sort();
  const recordCommitSha = record.commitSha;
  if (selection.runAll)
    return {
      plan: {
        ...base,
        changedFiles,
        recordCommitSha,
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
      changedFiles,
      recordCommitSha,
      runAll: false,
      shouldRecord: false,
      selectedTests: [...selection.tests].filter(([testFile]) => inProject(testFile)),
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
  if (repository.kind === "failed")
    return {
      plan: {
        root: path.resolve(cwd),
        project: "",
        mode: modeOption.mode,
        runAll: true,
        shouldRecord: false,
        reason: `running all tests without recording: ${path.resolve(cwd)} is not inside a git repository`,
        selectedTests: [],
        skippedTests: [],
        changedFiles: [],
      },
    };
  const { root } = repository.value;
  const base = {
    root,
    project: path.relative(root, fs.realpathSync(projectRoot)),
    mode: modeOption.mode,
    selectedTests: [],
    skippedTests: [],
    changedFiles: [],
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
