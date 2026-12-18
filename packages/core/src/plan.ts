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
  mode,
}: {
  cwd: string;
  projectRoot: string;
  coverWholeFiles?: boolean;
  mode: string | undefined;
}): { plan: Plan } => {
  const { root } = repositoryRoot({ cwd });
  const parsedMode = modeSchema.safeParse(mode);
  const base = {
    root,
    project: path.relative(root, fs.realpathSync(projectRoot)),
    mode: parsedMode.success ? parsedMode.data : "all",
    selectedTests: [],
    skippedTests: [],
    changedFiles: [],
  };
  if (!parsedMode.success)
    return {
      plan: {
        ...base,
        runAll: true,
        shouldRecord: true,
        reason: `mode must be "select" or "all" (got ${JSON.stringify(mode)}): running all tests and recording`,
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
