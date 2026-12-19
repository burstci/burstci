import { z } from "zod";
import { planSchema } from "../plan";
import { reasonKindSchema } from "../select/reason-kinds";

export const SKIPPED_BECAUSE =
  "None of the files, functions, directory listings, or packages the test used in the recorded run changed since the record.";

export const REPORT_LOG_MARKER = "burstci-selection-report: ";

export const testToolSchema = z.enum(["vitest", "jest", "playwright", "bun", "other"]);

export type TestTool = z.infer<typeof testToolSchema>;

export const runSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("github-actions"),
    repository: z.string(),
    workflow: z.string(),
    job: z.string(),
    runUrl: z.string(),
    runAttempt: z.string(),
    eventName: z.string(),
    ref: z.string(),
    baseRef: z.string(),
    headRef: z.string(),
  }),
  z.object({ kind: z.literal("other") }),
]);

export const selectionReportSchema = z.object({
  formatVersion: z
    .literal(1)
    .describe("Version of this report format; it changes when a field changes meaning."),
  schema: z.string().describe("URL of the JSON Schema of this report."),
  about: z.string().describe("What this file is and how to read it."),
  createdAt: z.string().describe("When burstci wrote this report (ISO 8601)."),
  commitSha: z
    .string()
    .optional()
    .describe("The commit checked out for this test run (HEAD); absent without a commit."),
  run: runSchema.describe(
    "Where the test run ran; on GitHub Actions, the run, job, and pull request refs.",
  ),
  testTool: testToolSchema.describe("The test tool whose burstci plugin wrote this report."),
  project: z
    .string()
    .describe("Directory of the test project relative to the root; empty for the root."),
  mode: planSchema.shape.mode.describe(
    "select runs the affected tests; all runs every test and records.",
  ),
  modeSource: planSchema.shape.modeSource.describe(
    "option: the mode came from the plugin option; fallback: the option was invalid, so every test ran.",
  ),
  runAll: z.boolean().describe("True when every test ran."),
  shouldRecord: z
    .boolean()
    .describe("True when this run records which files each test reads, for later selections."),
  reason: z.string().describe("Why burstci ran these tests, as printed in the log."),
  recordCommitSha: z
    .string()
    .optional()
    .describe("Commit of the record the selection compared against; absent without a record."),
  recordCreatedAt: z.string().optional().describe("When that record was made (ISO 8601)."),
  changedFiles: planSchema.shape.changedFiles.describe(
    "Files whose content differs between the record and this checkout, compared by git blob hash.",
  ),
  changedPackages: z
    .array(z.string())
    .describe("Packages whose locked version differs between the record and this checkout."),
  selectedTestCount: z.number().describe("Number of test files that ran."),
  skippedTestCount: z.number().describe("Number of test files that did not run."),
  selectedTests: z
    .array(
      z.object({
        testFile: z.string().describe("Path of the test file relative to the root."),
        reasonKind: reasonKindSchema.describe("The kind of reason; see reasonKinds."),
        reasonSubject: z
          .string()
          .describe("What the reason points at: a changed file, function, directory, or package."),
        reason: z.string().describe("The reason as printed in the log: reasonKind:reasonSubject."),
      }),
    )
    .describe("Each test file that ran, with the first reason found for it."),
  skippedTests: z.array(z.string()).describe("Test files that did not run."),
  skippedTestsBecause: z.string().describe("Why every skipped test was skipped."),
  reasonKinds: z.record(reasonKindSchema, z.string()).describe("What each reasonKind means."),
});

export type SelectionReport = z.infer<typeof selectionReportSchema>;

export const selectionReportJsonSchema = () => ({
  jsonSchema: z.toJSONSchema(selectionReportSchema),
});
