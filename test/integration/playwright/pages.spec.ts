import fs from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { writtenSelectionReports } from "../../helpers/selection-report";
import { burstciLine, createWorkspace } from "../../helpers/workspace";
import { preparePagesFixture } from "./helpers/pages-fixture";
import { PLAYWRIGHT_VERSIONS, runPlaywright } from "./helpers/session";

const ALL = ["a.spec.js", "api.spec.js", "b.spec.js", "c.spec.js"];
const MAIN_TEST = /\[main\] › (?:tests\/)?([a-z]+\.spec\.js)/g;
const USERS_TEST = /\[users\] › (?:tests\/)?([a-z]+\.spec\.js)/g;

describe.each(PLAYWRIGHT_VERSIONS)("playwright $version pages", ({ version, node }) => {
  const workspace = createWorkspace({ name: `playwright-${version}`, node });
  const savedRecord = `${workspace.directory}.record`;
  const records = workspace.inside({ file: ".burstci" }).filePath;
  const run = ({ mode }: { mode: "all" | "select" }) => {
    if (mode === "select") {
      fs.rmSync(records, { recursive: true, force: true });
      fs.cpSync(savedRecord, records, { recursive: true });
    }
    workspace.succeed({ command: "npm", args: ["run", "-s", "build"] });
    const { output } = runPlaywright({ workspace, mode });
    const matched = (pattern: RegExp) =>
      [...new Set([...output.matchAll(pattern)].map((match) => match[1]))].sort();
    return { output, tests: matched(MAIN_TEST), usersTests: matched(USERS_TEST) };
  };

  const restore = () => {
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    workspace.git({
      args: ["clean", "-qfd", "-e", "node_modules", "-e", ".burstci", "-e", "dist"],
    });
  };
  const changeAndSelect = ({
    write = {},
    append = {},
  }: {
    write?: Record<string, string>;
    append?: Record<string, string>;
  }) => {
    workspace.write({ files: write });
    Object.entries(append).forEach(([file, content]) => {
      workspace.append({ file, content });
    });
    const result = run({ mode: "select" });
    restore();
    return result;
  };

  beforeAll(() => {
    preparePagesFixture({ workspace, version });
  });

  test("record runs everything", () => {
    const { tests } = run({ mode: "all" });
    fs.rmSync(savedRecord, { recursive: true, force: true });
    fs.cpSync(records, savedRecord, { recursive: true });
    expect(tests).toEqual(ALL);
  });

  test("no change runs nothing in main", () => {
    expect(run({ mode: "select" }).tests).toEqual([]);
    expect(writtenSelectionReports({ workspace }).reports).toContainEqual(
      expect.objectContaining({ testTool: "playwright", mode: "select" }),
    );
  });

  test.each<{
    title: string;
    write?: Record<string, string>;
    append?: Record<string, string>;
    tests: string[];
  }>([
    { title: "web/a.js runs a", append: { "web/a.js": "// x\n" }, tests: ["a.spec.js"] },
    { title: "web/shared.js runs b", append: { "web/shared.js": "// x\n" }, tests: ["b.spec.js"] },
    { title: "server.js runs everything", append: { "server.js": "// x\n" }, tests: ALL },
    { title: "lib/srv.js runs everything", append: { "lib/srv.js": "// x\n" }, tests: ALL },
    {
      title: "a function the server calls runs everything",
      write: { "lib/srv.js": "exports.data = () => ({ n: 1 + 0 });\n" },
      tests: ALL,
    },
    {
      title: "tests/fixtures/x.json runs c",
      write: { "tests/fixtures/x.json": '{"v":1 }\n' },
      tests: ["c.spec.js"],
    },
    {
      title: "web/banner.txt read only by the build runs everything",
      write: { "web/banner.txt": "hi\n" },
      tests: ALL,
    },
    {
      title: "web/setup-data.json read by the setup project runs everything",
      write: { "web/setup-data.json": '{"ok":true }\n' },
      tests: ALL,
    },
    {
      title: "a new test runs only itself",
      write: {
        "tests/d.spec.js":
          "const { test } = require('@playwright/test');\ntest('d', async () => {});\n",
      },
      tests: ["d.spec.js"],
    },
  ])("$title", ({ write = {}, append = {}, tests }) => {
    expect(changeAndSelect({ write, append }).tests).toEqual(tests);
  });

  test("a function called while a shared module loads runs every test importing it", () => {
    const { usersTests } = changeAndSelect({
      write: { "lib/users.js": "exports.makeUsers = () => [{ name: 'user' }].slice();\n" },
    });
    expect(usersTests).toEqual(["usersone.spec.js", "userstwo.spec.js"]);
  });

  test("many changed files still reach the workers", () => {
    const notes = Object.fromEntries(
      Array.from({ length: 3000 }, (_, index) => [
        `notes/a-long-directory-name-for-notes/note-number-${index}.txt`,
        "note\n",
      ]),
    );
    const { tests } = changeAndSelect({ write: notes, append: { "web/a.js": "// x\n" } });
    expect(tests).toEqual(["a.spec.js"]);
  });

  test("all checks that a failed test would have been selected", () => {
    workspace.write({ files: { "tests/fixtures/x.json": '{"v":2}\n' } });
    const result = run({ mode: "all" });
    restore();
    expect(result.tests).toEqual(ALL);
    expect(burstciLine({ ...result, label: "check" }).line).toContain(
      "1 test file failed, all would have been selected",
    );
  });

  test("an app launched through playwright runs its test again", () => {
    runPlaywright({ workspace, mode: "all", environment: { FIXTURE_ELECTRON: "1" } });
    const { output } = runPlaywright({ workspace, mode: "select" });
    expect(output).toContain("run tests/c.spec.js  <- subprocess");
  });

  test("a config change runs everything", () => {
    expect(changeAndSelect({ append: { "playwright.config.js": "// y\n" } }).tests).toEqual(ALL);
  });
});
