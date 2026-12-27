import { beforeAll, describe, expect, test } from "vitest";
import {
  createWorkspace,
  installBurstci,
  type NodeVersion,
  ranTests,
} from "../../helpers/workspace";

const TEST_RESULT = /(?:PASS|FAIL) .*?((?:packages\/[a-z]+\/)?[a-z]+\.test\.js)/g;
const ALL_TESTS = [
  "packages/alpha/alpha.test.js",
  "packages/beta/beta.test.js",
  "packages/gamma/gamma.test.js",
  "root.test.js",
];

const JEST_VERSIONS: {
  version: string;
  node: NodeVersion;
  recordedLine: string;
  selectedTests: string[];
}[] = [
  {
    version: "29.7.0",
    node: "current",
    recordedLine: "recorded dependencies of 3 test files",
    selectedTests: ["packages/beta/beta.test.js", "packages/gamma/gamma.test.js"],
  },
  {
    version: "30.2.0",
    node: "current",
    recordedLine: "recorded dependencies of 3 test files",
    selectedTests: ["packages/beta/beta.test.js", "packages/gamma/gamma.test.js"],
  },
  {
    version: "27.5.1",
    node: "oldest",
    recordedLine: "3 test files ran without being recorded",
    selectedTests: [
      "packages/alpha/alpha.test.js",
      "packages/beta/beta.test.js",
      "packages/gamma/gamma.test.js",
    ],
  },
];

describe.each(JEST_VERSIONS)(
  "jest $version projects written as paths",
  ({ version, node, recordedLine, selectedTests }) => {
    const workspace = createWorkspace({ name: `jest-project-paths-${version}`, node });

    const run = ({
      mode,
      config = "jest.config.js",
    }: {
      mode: "all" | "select";
      config?: string;
    }) => {
      const { output } = workspace.run({
        command: "npx",
        args: ["jest", "--verbose", "--config", config],
        environment: { FIXTURE_MODE: mode },
      });
      return { output, ...ranTests({ output, pattern: TEST_RESULT }) };
    };

    beforeAll(() => {
      workspace.reset();
      workspace.write({
        files: {
          "package.json": '{ "name": "fixture", "private": true }\n',
          "jest.config.js": `module.exports = require('@burstci/jest')({
  testMatch: ['<rootDir>/root.test.js'],
  projects: ['<rootDir>/packages/*', '<rootDir>/jest.config.js'],
}, { mode: process.env.FIXTURE_MODE })
`,
          "packages/gamma/jest.config.js":
            "module.exports = { testEnvironmentOptions: { pattern: /gamma/ } }\n",
          "packages/gamma/gamma.test.js": "test('gamma', () => expect(3).toBe(3))\n",
          "duplicate.config.js":
            "module.exports = require('@burstci/jest')({ projects: ['<rootDir>/packages/alpha', '<rootDir>/packages/alpha/jest.config.js'] }, { mode: process.env.FIXTURE_MODE })\n",
          "missing.config.js":
            "module.exports = require('@burstci/jest')({ projects: ['<rootDir>/packages/*', '<rootDir>/missing'] }, { mode: process.env.FIXTURE_MODE })\n",
          "root.test.js": "test('root', () => expect(1).toBe(1))\n",
          "packages/notes.md": "not a project\n",
          "packages/alpha/jest.config.js":
            "module.exports = async () => ({ testEnvironment: 'node' })\n",
          "packages/alpha/alpha.js": "module.exports = { alpha: () => 1 }\n",
          "packages/alpha/alpha.test.js":
            "test('alpha', () => expect(require('./alpha').alpha()).toBe(1))\n",
          "packages/beta/package.json":
            '{ "name": "beta", "jest": { "testEnvironment": "node" } }\n',
          "packages/beta/beta.js": "module.exports = { beta: () => 2 }\n",
          "packages/beta/beta.test.js":
            "test('beta', () => expect(require('./beta').beta()).toBe(2))\n",
          ".gitignore": "node_modules/\n.burstci/\n",
        },
      });
      workspace.succeed({ command: "npm", args: ["install", "--save-dev", `jest@${version}`] });
      installBurstci({ workspace, packages: ["core", "jest"] });
      workspace.commit();
    });

    test("records every project and runs only the changed one", () => {
      const recorded = run({ mode: "all" });
      workspace.append({ file: "packages/beta/beta.js", content: "globalThis.changed = 1\n" });
      const selected = run({ mode: "select" });
      workspace.git({ args: ["checkout", "-q", "--", "."] });
      expect(recorded.tests).toEqual(ALL_TESTS);
      expect(recorded.output).toContain(recordedLine);
      expect(selected.tests).toEqual(selectedTests);
    });

    test("a project path that does not exist fails as it does without burstci", () => {
      const { output } = run({ mode: "all", config: "missing.config.js" });
      expect(output).toContain("Can't find a root directory");
    });

    test("two paths to the same project fail as they do without burstci", () => {
      const { output } = run({ mode: "all", config: "duplicate.config.js" });
      expect(output).toContain("Two projects resolved to the same config path");
    });
  },
);
