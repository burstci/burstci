import { beforeAll, describe, expect, test } from "vitest";
import { writtenSelectionReports } from "../../helpers/selection-report";
import {
  burstciLine,
  createWorkspace,
  installBurstci,
  type NodeVersion,
} from "../../helpers/workspace";

const JEST_VERSIONS: { version: string; node: NodeVersion }[] = [
  { version: "27.5.1", node: "oldest" },
  { version: "30.2.0", node: "current" },
];
const ALL = ["test/a.test.js", "test/async.test.js", "test/b.test.js", "test/c.test.js"];
const READING_DATA = ["test/b.test.js", "test/c.test.js"];
const TEST_RESULT = /(?:PASS|FAIL) (test\/[a-z]+\.test\.js)/g;

describe.each(JEST_VERSIONS)("jest $version", ({ version, node }) => {
  const workspace = createWorkspace({ name: `jest-${version}`, node });
  const run = ({
    mode,
    environment = {},
  }: {
    mode: "all" | "select";
    environment?: Record<string, string>;
  }) => {
    const { output } = workspace.run({
      command: "npx",
      args: ["jest", "--verbose"],
      environment: { FIXTURE_MODE: mode, ...environment },
    });
    return { output, tests: [...output.matchAll(TEST_RESULT)].map((match) => match[1]).sort() };
  };
  const restore = () => {
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    workspace.git({ args: ["clean", "-qfd", "-e", "node_modules", "-e", ".burstci"] });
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
  const configured = ({
    options,
    environment,
  }: {
    options: string;
    environment?: Record<string, string>;
  }) => {
    workspace.write({
      files: {
        "jest.config.js": `module.exports = require("@burstci/jest")(${options}, { mode: process.env.FIXTURE_MODE })\n`,
      },
    });
    const { output } = run({ mode: "all", environment });
    restore();
    return { output };
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true }\n',
        "src/a.js": `const vm = require('vm')
exports.a = () => new vm.Script('1', 'inline.js').runInThisContext() * new vm.Script('1').runInThisContext()
`,
        "empty-environment.js": "module.exports = {}\n",
        "plain-environment.js": "module.exports = class {}\n",
        "src/b.js": `const fs = require('fs'); const path = require('path')
exports.b = () => fs.readFileSync(path.join(__dirname, 'data.json'), 'utf8').length
`,
        "src/data.json": '{"x":1}\n',
        "src/promise.json": '{"y":1}\n',
        "src/callback.json": '{"z":1}\n',
        "test/async.test.js": `const fs = require('fs'); const path = require('path')
const readCallback = (file) => new Promise((resolve, reject) => fs.readFile(file, 'utf8', (error, text) => (error ? reject(error) : resolve(text))))
test('async', async () => {
  const promised = await fs.promises.readFile(path.join(__dirname, '../src/promise.json'), 'utf8')
  const called = await readCallback(path.join(__dirname, '../src/callback.json'))
  expect(JSON.parse(promised).y + JSON.parse(called).z).toBe(2)
})
`,
        "test/a.test.js":
          "const { a } = require('../src/a'); test('a', () => expect(a()).toBe(1))\n",
        "test/b.test.js":
          "const { b } = require('../src/b'); test('b', () => expect(b()).toBeGreaterThan(0))\n",
        "test/c.test.js":
          "test('c', () => { const { b } = require('../src/b'); expect(b()).toBeGreaterThan(0) })\n",
        "jest.config.js":
          "module.exports = require('@burstci/jest')({}, { mode: process.env.FIXTURE_MODE })\n",
        ".gitignore": "node_modules/\n.burstci/\n",
      },
    });
    workspace.succeed({ command: "npm", args: ["install", "--save-dev", `jest@${version}`] });
    installBurstci({ workspace, packages: ["core", "jest"] });
    workspace.commit();
  });

  test("record runs every test", () => {
    expect(run({ mode: "all" }).tests).toEqual(ALL);
  });

  test("no change runs nothing", () => {
    expect(run({ mode: "select" }).tests).toEqual([]);
    expect(writtenSelectionReports({ workspace }).reports).toContainEqual(
      expect.objectContaining({ testTool: "jest", mode: "select" }),
    );
  });

  test.each<{
    title: string;
    write?: Record<string, string>;
    append?: Record<string, string>;
    tests: string[];
  }>([
    { title: "src/b.js runs b and c", append: { "src/b.js": "// x\n" }, tests: READING_DATA },
    {
      title: "data.json read at runtime runs b and c",
      write: { "src/data.json": '{"x":2}\n' },
      tests: READING_DATA,
    },
    {
      title: "a file read through fs.promises runs its test",
      write: { "src/promise.json": '{"y":1 }\n' },
      tests: ["test/async.test.js"],
    },
    {
      title: "a file read through a callback runs its test",
      write: { "src/callback.json": '{"z":1 }\n' },
      tests: ["test/async.test.js"],
    },
    {
      title: "a new test runs only itself",
      write: { "test/d.test.js": "test('d', () => {})\n" },
      tests: ["test/d.test.js"],
    },
  ])("$title", ({ write = {}, append = {}, tests }) => {
    expect(changeAndSelect({ write, append }).tests).toEqual(tests);
  });

  test("all checks that a failed test would have been selected", () => {
    workspace.write({ files: { "src/a.js": "exports.a = () => 2\n" } });
    const result = run({ mode: "all" });
    restore();
    expect(result.tests).toEqual(ALL);
    expect(burstciLine({ ...result, label: "check" }).line).toContain(
      "1 test file failed, all would have been selected",
    );
  });

  test("a config change runs everything", () => {
    expect(changeAndSelect({ append: { "jest.config.js": "// y\n" } }).tests).toEqual(ALL);
  });

  test("a config function and a test environment by package name", () => {
    const { output } = configured({
      options: 'async () => ({ testEnvironment: "jest-environment-node" })',
      environment: { NODE_OPTIONS: "--no-warnings" },
    });
    expect(output).toContain("recorded dependencies of 4 test files");
  });

  test.each([
    {
      title: "a test environment without a constructor",
      options: '{ testEnvironment: "./empty-environment.js" }',
      message: "cannot load test environment ./empty-environment.js",
    },
    {
      title: "a test environment without setup",
      options: '{ testEnvironment: "./plain-environment.js" }',
      message: "the base test environment has no setup or teardown",
    },
  ])("$title", ({ options, message }) => {
    expect(configured({ options }).output).toContain(message);
  });
});
