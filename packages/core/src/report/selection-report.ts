import fs from "node:fs";
import path from "node:path";
import type { z } from "zod";
import { coreEnvironment } from "../environment";
import { attempt } from "../failure";
import { headCommitSha } from "../git";
import type { Plan } from "../plan";
import { projectKey, storeDirectory } from "../store/index";
import { REASON_KINDS, reasonKindSchema } from "./reason-kinds";
import {
  type runSchema,
  type SelectionReport,
  SKIPPED_BECAUSE,
  selectionReportSchema,
  type TestTool,
} from "./selection-report-schema";

const SCHEMA_URL =
  "https://raw.githubusercontent.com/burstci/burstci/main/schemas/selection-report-v1.schema.json";

const ABOUT =
  "burstci chose which test files to run in this test run. selectedTests lists each test file that ran and why (reasonKinds explains each kind); skippedTests did not run because nothing they used in the recorded run changed since the record. To check the selection, compare it with a run of every test on the same commit: a skipped test that fails there is a missed test.";

const runOf = (): { run: z.infer<typeof runSchema> } => {
  const { values } = coreEnvironment.read();
  if (values.GITHUB_ACTIONS !== "true") return { run: { kind: "other" } };
  return {
    run: {
      kind: "github-actions",
      repository: values.GITHUB_REPOSITORY,
      workflow: values.GITHUB_WORKFLOW,
      job: values.GITHUB_JOB,
      runUrl: `${values.GITHUB_SERVER_URL}/${values.GITHUB_REPOSITORY}/actions/runs/${values.GITHUB_RUN_ID}`,
      runAttempt: values.GITHUB_RUN_ATTEMPT,
      eventName: values.GITHUB_EVENT_NAME,
      ref: values.GITHUB_REF,
      baseRef: values.GITHUB_BASE_REF,
      headRef: values.GITHUB_HEAD_REF,
    },
  };
};

const selectedTestOf = ({ testFile, reason }: { testFile: string; reason: string }) => {
  const [kind, ...subject] = reason.split(":");
  return {
    testFile,
    reasonKind: reasonKindSchema.parse(kind),
    reasonSubject: subject.join(":"),
    reason,
  };
};

export const selectionReportOf = ({
  plan,
  testTool = "other",
}: {
  plan: Plan;
  testTool?: TestTool;
}): { report: SelectionReport } => {
  const head = attempt({ run: () => headCommitSha({ cwd: plan.root }) });
  return {
    report: selectionReportSchema.parse({
      formatVersion: 1,
      schema: SCHEMA_URL,
      about: ABOUT,
      createdAt: new Date().toISOString(),
      commitSha: head.kind === "succeeded" ? head.value.commitSha : undefined,
      ...runOf(),
      testTool,
      project: plan.project,
      mode: plan.mode,
      modeSource: plan.modeSource,
      runAll: plan.runAll,
      shouldRecord: plan.shouldRecord,
      reason: plan.reason,
      recordCommitSha: plan.recordCommitSha,
      recordCreatedAt: plan.recordCreatedAt,
      changedFiles: plan.fileChanges,
      changedPackages: plan.changedPackages,
      selectedTestCount: plan.selectedTests.length,
      skippedTestCount: plan.skippedTests.length,
      selectedTests: plan.selectedTests.map(([testFile, reason]) =>
        selectedTestOf({ testFile, reason }),
      ),
      skippedTests: plan.skippedTests,
      skippedTestsBecause: SKIPPED_BECAUSE,
      reasonKinds: REASON_KINDS,
    }),
  };
};

export const writeSelectionReport = ({
  root,
  report,
}: {
  root: string;
  report: SelectionReport;
}): { relativePath: string } => {
  const { directory } = storeDirectory({ root });
  const suffix = report.project ? `-${projectKey({ project: report.project }).key}` : "";
  const filePath = path.join(directory, `last-selection${suffix}.json`);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(report, null, 1));
  return { relativePath: path.relative(root, filePath) };
};
