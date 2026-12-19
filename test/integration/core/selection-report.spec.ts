import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import { z } from "zod";
import { REPOSITORY } from "../../helpers/workspace";
import { CORE_VERSIONS, createCoreSession } from "./helpers/session";

const REPORT = ".burstci/last-selection.json";
const MARKER = "burstci-selection-report: ";
const GITHUB_ACTIONS = {
  GITHUB_ACTIONS: "true",
  GITHUB_SERVER_URL: "https://github.example",
  GITHUB_REPOSITORY: "example/shop",
  GITHUB_RUN_ID: "42",
  GITHUB_JOB: "test",
  GITHUB_EVENT_NAME: "pull_request",
  GITHUB_BASE_REF: "main",
};

const reportSchema = z.looseObject({
  formatVersion: z.number(),
  commitSha: z.string().optional(),
  mode: z.string(),
  modeSource: z.string(),
  runAll: z.boolean(),
  recordCommitSha: z.string().optional(),
  run: z.looseObject({ kind: z.string(), runUrl: z.string().optional() }),
  testTool: z.string(),
  changedFiles: z.array(z.object({ filePath: z.string(), change: z.string() })),
  selectedTestCount: z.number(),
  skippedTestCount: z.number(),
  selectedTests: z.array(
    z.object({
      testFile: z.string(),
      reasonKind: z.string(),
      reasonSubject: z.string(),
      reason: z.string(),
    }),
  ),
  skippedTests: z.array(z.string()),
});

describe.each(CORE_VERSIONS)("core selection report on the $name Node", ({ name, node }) => {
  const session = createCoreSession({ name: `core-report-${name}`, node });
  const { workspace, runner, select, rerecord, restore } = session;
  const report = () => ({
    report: reportSchema.parse(JSON.parse(workspace.read({ file: REPORT }).text)),
  });

  beforeAll(() => {
    session.prepare();
    rerecord();
  });

  test("a selection explains each test it ran and lists the skipped ones", () => {
    workspace.write({ files: { "src/template.txt": "template2\n" } });
    const { output } = select();
    restore();
    const { report: written } = report();
    expect(output).toContain(`burstci: selection report in ${REPORT}`);
    expect(written).toMatchObject({
      formatVersion: 1,
      mode: "select",
      modeSource: "option",
      runAll: false,
      run: { kind: "other" },
      testTool: "other",
      changedFiles: [{ filePath: "src/template.txt", change: "modified" }],
    });
    expect(written.recordCommitSha).toBe(written.commitSha);
    expect(written.selectedTests).toContainEqual({
      testFile: "test/generated.test.mjs",
      reasonKind: "generated",
      reasonSubject: "gen/output.txt <- src/template.txt",
      reason: "generated:gen/output.txt <- src/template.txt",
    });
    expect(written.skippedTestCount).toBe(written.skippedTests.length);
    expect(written.skippedTests).toContain("test/lib.test.mjs");
  });

  test("added and removed files are told apart", () => {
    workspace.write({ files: { "src/listing/three.txt": "three\n" } });
    workspace.remove({ file: "src/listing/one.txt" });
    select();
    restore();
    expect(report().report.changedFiles).toEqual([
      { filePath: "src/listing/one.txt", change: "removed" },
      { filePath: "src/listing/three.txt", change: "added" },
    ]);
  });

  test("an invalid mode is reported as a fallback that ran every test", () => {
    runner({ environment: { FIXTURE_MODE: "sometimes" } });
    expect(report().report).toMatchObject({ mode: "all", modeSource: "fallback", runAll: true });
  });

  test("outside a git repository the report is written without a commit", () => {
    const { output } = runner({ mode: "select", environment: { GIT_DIR: "/nonexistent" } });
    expect(output).toContain(`burstci: selection report in ${REPORT}`);
    const { report: written } = report();
    expect(written).toMatchObject({ modeSource: "option", runAll: true, changedFiles: [] });
    expect(written.commitSha).toBeUndefined();
  });

  test("GitHub Actions gets the report in the log and the step summary", () => {
    fs.rmSync(session.summary, { force: true });
    workspace.write({ files: { "src/template.txt": "template2\n" } });
    const { output } = runner({
      mode: "select",
      environment: { ...GITHUB_ACTIONS, GITHUB_STEP_SUMMARY: session.summary },
    });
    restore();
    const logged = output.split("\n").find((line) => line.startsWith(MARKER)) ?? "";
    const { report: fromLog } = {
      report: reportSchema.parse(JSON.parse(logged.slice(MARKER.length))),
    };
    expect(output).toContain("::group::burstci selection report");
    expect(fromLog.run).toMatchObject({
      kind: "github-actions",
      runUrl: "https://github.example/example/shop/actions/runs/42",
    });
    const { text } = session.summaryText();
    expect(text).toContain("For AI review");
    expect(text).toContain("<summary>Selection report JSON");
    expect(text).toContain(
      "| test/generated.test.mjs | generated:gen/output.txt <- src/template.txt |",
    );
    expect(text).not.toContain('"skippedTests"');
  });

  test("the published JSON Schema matches the report format", () => {
    const { output } = workspace.run({
      command: "node",
      args: [
        "--input-type=module",
        "-e",
        'import { selectionReportJsonSchema } from "@burstci/core"; process.stdout.write(JSON.stringify(selectionReportJsonSchema().jsonSchema, null, 2));',
      ],
    });
    expect(JSON.parse(output)).toEqual(
      JSON.parse(
        fs.readFileSync(path.join(REPOSITORY, "schemas/selection-report-v1.schema.json"), "utf8"),
      ),
    );
  });
});
