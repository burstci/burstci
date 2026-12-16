import fs from "node:fs";
import zlib from "node:zlib";
import { beforeAll, describe, expect, test } from "vitest";
import { CORE_VERSIONS, createCoreSession } from "./helpers/session";

const RECORDS = ".burstci/records/_root";
const WEB = ["apps/web"];
const WEB_TEST = ["apps/web/test/web.test.mjs"];

describe.each(CORE_VERSIONS)("core records on the $name Node", ({ name, node }) => {
  const session = createCoreSession({ name: `core-records-${name}`, node });
  const { workspace, runner, select, rerecord, restore, changed } = session;
  const recordFiles = () => ({
    files: fs.readdirSync(workspace.inside({ file: RECORDS }).filePath).sort(),
  });

  beforeAll(() => {
    session.prepare();
    rerecord();
  });

  test("a project in a subdirectory records on its own", () => {
    runner({ mode: "all", project: WEB, environment: { GITHUB_STEP_SUMMARY: session.summary } });
    const { tests } = changed({
      files: { "apps/web/web.mjs": "export const web = () => 1 // x\n" },
      project: WEB,
    });
    expect(tests).toEqual(WEB_TEST);
    expect(session.summaryText().text).toContain("(apps/web)");
  });

  test("a project reports a missed test as a GitHub warning", () => {
    const { output } = runner({
      mode: "all",
      project: WEB,
      environment: { FAIL_WEB: "1", GITHUB_ACTIONS: "true" },
    });
    restore();
    expect(output).toContain("::warning title=burstci::");
  });

  test("a record committed to git is ignored", () => {
    workspace.git({ args: ["add", "-f", RECORDS] });
    const { output } = select();
    workspace.git({ args: ["rm", "-r", "-q", "-f", "--cached", ".burstci"] });
    expect(output).toContain("records committed to git are ignored");
  });

  test("nothing changed writes an empty summary", () => {
    const { tests } = select();
    expect(tests).toEqual([]);
    expect(session.summaryText().text).toContain("running 0 of");
  });

  test("a test tool config of a project runs its tests", () => {
    const { output, tests } = changed({
      appended: { "apps/web/vitest.config.mjs": "// x\n" },
      project: WEB,
    });
    expect(tests).toEqual(WEB_TEST);
    expect(output).toContain("config:apps/web");
  });

  test("a tsconfig the root extends runs everything", () => {
    const { output } = changed({
      files: { "configs/tsconfig.root.json": '{ "compilerOptions": { "strict": true } }\n' },
    });
    rerecord();
    expect(output).toContain("config:tsconfig");
  });

  test("a pull request selects in CI", () => {
    workspace.write({ files: { "src/shared.json": '{"shared":3}\n' } });
    const { output } = runner({ environment: { CI: "true", GITHUB_EVENT_NAME: "pull_request" } });
    restore();
    expect(output).toContain("running 22 of");
  });

  test.each<{
    title: string;
    files: Record<string, string>;
    appended: Record<string, string>;
    reason: string;
  }>([
    {
      title: "a CI workflow runs everything",
      files: { ".github/workflows/ci.yml": "name: changed\n" },
      appended: {},
      reason: "ci:.github/workflows/ci.yml",
    },
    {
      title: "the setup of the main process runs everything",
      files: {},
      appended: { "test/setup.mjs": "// x\n" },
      reason: "main-process:test/setup.mjs",
    },
  ])("$title", ({ files, appended, reason }) => {
    const { output } = changed({ files, appended });
    rerecord();
    expect(output).toContain(reason);
  });

  test("a failing setup is reported", () => {
    workspace.append({ file: "test/setup.mjs", content: 'throw new Error("setup broke")\n' });
    const { output } = runner({ mode: "all" });
    restore();
    rerecord();
    expect(output).toContain("running the setup failed");
  });

  test("the last selection cannot be written", () => {
    workspace.remove({ file: ".burstci/last-selection.json" });
    fs.mkdirSync(workspace.inside({ file: ".burstci/last-selection.json" }).filePath);
    const { output } = select();
    workspace.remove({ file: ".burstci/last-selection.json" });
    expect(output).toContain("writing the last selection failed");
  });

  test("a CommonJS module is followed", () => {
    const { output } = changed({
      files: { "packages/legacy/index.cjs": "module.exports = { legacy: () => 1 } // x\n" },
    });
    expect(output).toContain("running 1 of");
  });

  test("a project without tests records nothing", () => {
    const { output } = runner({ mode: "all", project: ["apps/empty"] });
    expect(output).toContain("recorded dependencies of 0 test files");
  });

  test("unreadable records run everything", () => {
    const [first, ...rest] = recordFiles().files;
    workspace.write({ files: { [`${RECORDS}/${first}`]: "broken\n" } });
    rest.forEach((file) => {
      fs.writeFileSync(
        workspace.inside({ file: `${RECORDS}/${file}` }).filePath,
        zlib.gzipSync("{}\n"),
      );
    });
    const { output } = select();
    expect(output).toContain("records are unreadable or in an old format");
    expect(output).toContain("reading the record");
  });

  test("only the newest 5 records are kept", () => {
    Array.from({ length: 6 }, (_, index) => index + 1).forEach((number) => {
      workspace.git({ args: ["commit", "-q", "--allow-empty", "-m", `empty ${number}`] });
      rerecord();
    });
    expect(recordFiles().files).toHaveLength(5);
  });

  test("a new test runs only itself", () => {
    workspace.write({
      files: { "test/new.test.mjs": "import fs from 'node:fs'\nfs.existsSync('src')\n" },
    });
    const { output } = select();
    workspace.remove({ file: "test/new.test.mjs" });
    expect(output).toContain("running 1 of");
  });

  test("the newest of several records is used", () => {
    expect(select().output).toContain("running 0 of");
  });
});
