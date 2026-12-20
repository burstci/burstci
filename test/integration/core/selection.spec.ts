import fs from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { CORE_VERSIONS, createCoreSession } from "./helpers/session";
import { SHARED_TESTS } from "./helpers/test-files";

const STRICT_TSCONFIG = '{ "compilerOptions": { "strict": true } }\n';

describe.each(CORE_VERSIONS)("core selection on the $name Node", ({ name, node }) => {
  const session = createCoreSession({ name: `core-selection-${name}`, node });
  const { workspace, runner, select, rerecord, restore, changed } = session;

  beforeAll(session.prepare);

  test("no record yet runs everything", () => {
    const { output } = runner({
      mode: "select",
      environment: { NODE_OPTIONS: undefined, CI: undefined },
    });
    workspace.remove({ file: ".burstci" });
    expect(output).toContain("no record yet: running all tests to record");
  });

  test("the all mode records every test", () => {
    const { output } = runner({
      mode: "all",
      environment: { NODE_OPTIONS: undefined, CI: "true", GITHUB_STEP_SUMMARY: session.summary },
    });
    expect(output).toContain("running all tests and recording");
    expect(output).toContain("more recording problems");
  });

  test("a shared file runs 22 tests and shows 20", () => {
    const { output, tests } = changed({ files: { "src/shared.json": '{"shared":2}\n' } });
    expect(tests).toEqual(SHARED_TESTS);
    expect(output).toContain("... and 2 more");
    expect(session.summaryText().text).toContain("<summary>Skipped");
  });

  test.each<{ title: string; files: Record<string, string>; tests: string[]; reason: string }>([
    {
      title: "a generated file follows its sources",
      files: { "src/template.txt": "template2\n" },
      tests: ["test/generated.test.mjs", "test/template.test.mjs"],
      reason: "generated:gen/output.txt <- src/template.txt",
    },
    {
      title: "an ignored file follows its package",
      files: { "packages/lib/notes.txt": "notes2\n" },
      tests: ["test/lib.test.mjs"],
      reason: "owner:packages/lib via packages/lib/cache.txt",
    },
    {
      title: "an ignored file follows the local packages its package depends on",
      files: { "packages/builder/template.txt": "template2\n" },
      tests: ["test/lib.test.mjs"],
      reason: "owner:packages/builder via packages/lib/cache.txt",
    },
    {
      title: "an ignored file follows a local package written as an alias",
      files: { "packages/aliased/helper.txt": "helper2\n" },
      tests: ["test/lib.test.mjs"],
      reason: "owner:packages/aliased via packages/lib/cache.txt",
    },
    {
      title: "an ignored file follows a local package written as a path",
      files: { "packages/linked-folder/linked.txt": "linked2\n" },
      tests: ["test/lib.test.mjs"],
      reason: "owner:packages/linked-folder via packages/lib/cache.txt",
    },
    {
      title: "an extended tsconfig runs the tests reading its directory",
      files: { "configs/tsconfig.base.json": STRICT_TSCONFIG },
      tests: ["test/lib.test.mjs"],
      reason: "tsconfig:packages/lib/",
    },
    {
      title: "a tsconfig extended by directory",
      files: { "packages/shared/tsconfig.json": STRICT_TSCONFIG },
      tests: ["test/other.test.mjs"],
      reason: "tsconfig:packages/other/index.js",
    },
    {
      title: "a resolve field of package.json",
      files: {
        "packages/other/package.json":
          '{ "name": "other", "type": "module", "main": "./index.js" }\n',
      },
      tests: ["test/other.test.mjs"],
      reason: "packages/other",
    },
    {
      title: "an unreadable package.json",
      files: { "packages/other/package.json": "{ broken\n" },
      tests: ["test/other.test.mjs"],
      reason: "run test/other.test.mjs",
    },
    {
      title: "a new file in a listed directory",
      files: { "src/listing/two.txt": "two\n" },
      tests: ["test/listing.test.mjs"],
      reason: "list:src/listing",
    },
    {
      title: "a file read before the test rewrites it",
      files: { "src/rewritten.txt": "rewritten 2\n" },
      tests: ["test/rewrite.test.mjs"],
      reason: "read:src/rewritten.txt",
    },
    {
      title: "a file that now exists",
      files: { "src/maybe.txt": "maybe\n" },
      tests: ["test/listing.test.mjs"],
      reason: "exists:src/maybe.txt",
    },
  ])("$title", ({ files, tests, reason }) => {
    const result = changed({ files });
    expect(result.tests).toEqual(tests);
    expect(result.output).toContain(reason);
  });

  test("a deleted package.json", () => {
    workspace.remove({ file: "packages/other/package.json" });
    const { tests } = select();
    restore();
    expect(tests).toEqual(["test/other.test.mjs"]);
  });

  test("a deleted package.json of a package with an ignored file", () => {
    workspace.remove({ file: "packages/lib/package.json" });
    const { tests } = select();
    restore();
    expect(tests).toEqual(["test/lib.test.mjs"]);
  });

  test("a changed test runs itself", () => {
    const { output, tests } = changed({ appended: { "test/template.test.mjs": "// x\n" } });
    expect(tests).toEqual(["test/template.test.mjs"]);
    expect(output).toContain("<- self");
  });

  test("a test that failed last time runs again", () => {
    runner({ mode: "all", environment: { FAIL_TEMPLATE: "1" } });
    const { output, tests } = select();
    rerecord();
    expect(tests).toEqual(["test/template.test.mjs"]);
    expect(output).toContain("previous-failure");
  });

  test.each<{ title: string; environment: Record<string, string> }>([
    { title: "a program that is not Node", environment: { UNRECORDED_TEMPLATE: "1" } },
    {
      title: "a program found on PATH before node_modules/.bin",
      environment: { UNRECORDED_COMMAND: "sh -c true" },
    },
    {
      title: "a program inside a command substitution",
      environment: { UNRECORDED_COMMAND: "true $(burstci-missing-program)" },
    },
    {
      title: "an executable that cannot be read",
      environment: { UNRECORDED_COMMAND: "./tools/unreadable-tool" },
    },
  ])("a test with a subprocess the tool could not record runs again: $title", ({ environment }) => {
    runner({ mode: "all", environment });
    const { output, tests } = select();
    rerecord();
    expect(tests).toEqual(["test/template.test.mjs"]);
    expect(output).toContain("<- subprocess");
  });

  test("a file that cannot be hashed runs everything", () => {
    workspace.remove({ file: "src/listing/one.txt" });
    fs.mkdirSync(workspace.inside({ file: "src/listing/one.txt" }).filePath);
    const { output } = select();
    workspace.remove({ file: "src/listing/one.txt" });
    restore();
    expect(output).toContain("selection failed, running all tests");
  });
});
