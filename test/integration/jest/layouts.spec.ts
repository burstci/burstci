import { beforeAll, describe, expect, test } from "vitest";
import {
  burstciLine,
  createWorkspace,
  installBurstci,
  type NodeVersion,
} from "../../helpers/workspace";

const JEST_VERSIONS: { version: string; node: NodeVersion; recordedWithPathProject: number }[] = [
  { version: "27.5.1", node: "oldest", recordedWithPathProject: 1 },
  { version: "28.1.3", node: "current", recordedWithPathProject: 1 },
  { version: "29.7.0", node: "current", recordedWithPathProject: 2 },
  { version: "30.2.0", node: "current", recordedWithPathProject: 2 },
];
const TEST_RESULT = /(?:PASS|FAIL) .*?(test\/[a-z]+\.test\.js)/g;
const PROJECTS_CONFIG = `module.exports = require('@burstci/jest')({
  rootDir: '..',
  projects: [
    { displayName: 'one', rootDir: '.', testMatch: ['<rootDir>/test/a.test.js'], testEnvironment: 'node' },
    { displayName: 'two', rootDir: '.', testMatch: ['<rootDir>/test/b.test.js', '<rootDir>/test/d.test.js'] },
  ],
}, { mode: process.env.FIXTURE_MODE })
`;
const RUNNER = `const { createEmptyTestResult } = require('@jest/test-result')
function Runner() {}
Runner.prototype.runTests = async function (tests, watcher, onStart, onResult) {
  for (const test of tests) {
    await onStart(test)
    await onResult(test, { ...createEmptyTestResult(), testFilePath: test.path, testExecError: null, perfStats: { start: 1, end: 2, runtime: 1, slow: false } })
  }
}
module.exports = Runner
`;

describe.each(JEST_VERSIONS)(
  "jest $version layouts",
  ({ version, node, recordedWithPathProject }) => {
    const workspace = createWorkspace({ name: `jest-layouts-${version}`, node });
    const run = ({
      mode,
      config,
      environment = {},
    }: {
      mode: string;
      config: string;
      environment?: Record<string, string>;
    }) => {
      const { output } = workspace.run({
        command: "npx",
        args: ["jest", "--verbose", "--config", config],
        environment: { FIXTURE_MODE: mode, ...environment },
      });
      return { output, tests: [...output.matchAll(TEST_RESULT)].map((match) => match[1]).sort() };
    };
    const restore = () => {
      workspace.git({ args: ["checkout", "-q", "--", "."] });
      workspace.git({ args: ["clean", "-qfd", "-e", "node_modules", "-e", ".burstci"] });
    };

    beforeAll(() => {
      workspace.reset();
      workspace.write({
        files: {
          "package.json": '{ "name": "fixture", "private": true }\n',
          "src/a.js": "exports.a = () => 1\n",
          "src/b.js": `const fs = require('fs'); const path = require('path')
exports.b = () => fs.readFileSync(path.join(__dirname, 'data.json'), 'utf8').length
`,
          "src/data.json": '{"x":1}\n',
          "test/a.test.js":
            "const { a } = require('../src/a'); test('a', () => expect(a()).toBe(1))\n",
          "test/b.test.js":
            "const { b } = require('../src/b'); test('b', () => expect(b()).toBeGreaterThan(0))\n",
          "config/jest.config.js": PROJECTS_CONFIG,
          "config/runner.config.js":
            "module.exports = require('@burstci/jest')({ rootDir: '..', runner: '<rootDir>/runner.js' }, { mode: process.env.FIXTURE_MODE })\n",
          "runner.js": RUNNER,
          "config/mixed.config.js":
            "module.exports = require('@burstci/jest')({ rootDir: '..', projects: [{ rootDir: '.', testMatch: ['<rootDir>/test/a.test.js'] }, { rootDir: '.', testMatch: ['<rootDir>/test/b.test.js'], runner: '<rootDir>/runner.js' }] }, { mode: process.env.FIXTURE_MODE })\n",
          "config/jest.config.mjs":
            "import burstci from '@burstci/jest'\nexport default burstci({ rootDir: '..', projects: [{ displayName: 'one', rootDir: '.', testMatch: ['<rootDir>/test/a.test.js'] }, '<rootDir>/extra'] }, { mode: process.env.FIXTURE_MODE })\n",
          "extra/jest.config.js": "module.exports = { testMatch: ['<rootDir>/*.check.js'] }\n",
          "extra/one.check.js": "test('one', () => {})\n",
          ".gitignore": "node_modules/\n.burstci/\n",
        },
      });
      workspace.succeed({ command: "npm", args: ["install", "--save-dev", `jest@${version}`] });
      installBurstci({ workspace, packages: ["core", "jest"] });
      workspace.commit();
    });

    test("projects in a config with a relative rootDir record and select", () => {
      const config = "config/jest.config.js";
      const recorded = run({ mode: "all", config });
      workspace.write({ files: { "src/data.json": '{"x":2}\n' } });
      const selected = run({ mode: "select", config });
      restore();
      expect(recorded.output).toContain("recorded dependencies of 2 test files");
      expect(selected.tests).toEqual(["test/b.test.js"]);
    });

    test("a new failing test is not counted as missed", () => {
      const config = "config/jest.config.js";
      run({ mode: "all", config });
      workspace.write({ files: { "test/d.test.js": "test('d', () => expect(1).toBe(2))\n" } });
      const result = run({ mode: "all", config });
      restore();
      run({ mode: "all", config });
      expect(burstciLine({ ...result, label: "check" }).line).toContain(
        "1 test file failed, all would have been selected",
      );
    });

    test("a custom runner that skips the test environment says nothing was recorded", () => {
      const { output } = run({ mode: "all", config: "config/runner.config.js" });
      expect(output).toContain("no test file was recorded");
    });

    test("tests that ran without being recorded are counted", () => {
      const { output } = run({ mode: "all", config: "config/mixed.config.js" });
      expect(output).toContain("recorded dependencies of 1 test files");
      expect(output).toContain("1 test files ran without being recorded");
    });

    test("outside a git repository every test runs without a record", () => {
      const { output, tests } = run({
        mode: "select",
        config: "config/jest.config.js",
        environment: { GIT_DIR: "/nonexistent" },
      });
      expect(output).toContain("is not inside a git repository");
      expect(tests).toEqual(["test/a.test.js", "test/b.test.js"]);
    });

    test("an ES module config with a project in its own folder", () => {
      const { output } = run({ mode: "all", config: "config/jest.config.mjs" });
      expect(output).toContain(`recorded dependencies of ${recordedWithPathProject} test files`);
      expect(output).toContain("extra/one.check.js");
    });
  },
);
