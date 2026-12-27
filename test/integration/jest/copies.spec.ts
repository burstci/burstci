import { beforeAll, describe, expect, test } from "vitest";
import { COPIED_FILE, COPIED_FILES, copyTests, NEW_FILE, otherTests } from "../../helpers/copies";
import { createWorkspace, installBurstci, ranTests } from "../../helpers/workspace";

const STYLE = {
  extension: "js",
  header:
    "const fs = require('fs')\nconst os = require('os')\nconst path = require('path')\nconst { pathToFileURL } = require('url')",
};
const TESTS = copyTests(STYLE);

describe("jest 30.2.0 tests that open and copy files", () => {
  const workspace = createWorkspace({ name: "jest-copies", node: "current" });
  const run = ({ mode }: { mode: "all" | "select" }) =>
    ranTests({
      ...workspace.run({
        command: "npx",
        args: ["jest"],
        environment: { FIXTURE_MODE: mode },
      }),
      pattern: /(?:PASS|FAIL) (test\/\S+\.test\.js)/g,
    }).tests;

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true }\n',
        "jest.config.js":
          "module.exports = require('@burstci/jest')({}, { mode: process.env.FIXTURE_MODE })\n",
        ".gitignore": "node_modules/\n.burstci/\ndist/\n",
        "notes.js": "notes\n",
        ...COPIED_FILES,
        ...TESTS,
        ...otherTests(STYLE),
      },
    });
    workspace.succeed({ command: "npm", args: ["install", "--save-dev", "jest@30.2.0"] });
    installBurstci({ workspace, packages: ["core", "jest"] });
    workspace.commit();
    run({ mode: "all" });
  });

  test("a change to the file runs each of them", () => {
    workspace.write({ files: { [COPIED_FILE]: "mug\n" } });
    expect(run({ mode: "select" })).toEqual(Object.keys(TESTS));
  });

  test("a change to another file runs none of them", () => {
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    workspace.write({ files: { "notes.js": "changed\n" } });
    expect(run({ mode: "select" })).toEqual([]);
  });

  test("a new file runs the tests that listed its folder", () => {
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    workspace.write({ files: { [NEW_FILE]: "pot\n" } });
    expect(run({ mode: "select" })).toEqual([
      "test/folder.test.js",
      "test/later.test.js",
      "test/walked.test.js",
    ]);
  });
});
