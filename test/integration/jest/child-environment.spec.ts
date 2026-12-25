import { beforeAll, describe, expect, test } from "vitest";
import {
  createWorkspace,
  installBurstci,
  type NodeVersion,
  ranTests,
} from "../../helpers/workspace";

const JEST_VERSIONS: { version: string; node: NodeVersion }[] = [
  { version: "27.5.1", node: "oldest" },
  { version: "28.1.3", node: "current" },
  { version: "29.7.0", node: "current" },
  { version: "30.2.0", node: "current" },
];
const TEST_RESULT = /(?:PASS|FAIL) .*?(test\/[a-z]+\.test\.js)/g;
const SPAWNING_TEST = `const { spawnSync } = require('child_process')
const path = require('path')
test('reads through a child process', () => {
  const { stdout } = spawnSync(process.execPath, [path.join(__dirname, '../src/read.js')], {
    env: { ...process.env },
    encoding: 'utf8',
  })
  expect(stdout).toBe('data')
})
`;

describe.each(JEST_VERSIONS)("jest $version child environment", ({ version, node }) => {
  const workspace = createWorkspace({ name: `jest-child-environment-${version}`, node });
  const run = ({ mode }: { mode: string }) => {
    const { output } = workspace.run({
      command: "npx",
      args: ["jest", "--verbose"],
      environment: { FIXTURE_MODE: mode },
    });
    return { output, ...ranTests({ output, pattern: TEST_RESULT }) };
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true }\n',
        ".gitignore": "node_modules/\n.burstci/\n",
        "jest.config.js":
          "module.exports = require('@burstci/jest')({ testEnvironment: 'node' }, { mode: process.env.FIXTURE_MODE })\n",
        "src/read.js":
          "process.stdout.write(require('fs').readFileSync(require('path').join(__dirname, 'data.txt'), 'utf8').trim())\n",
        "src/data.txt": "data\n",
        "src/other.js": "exports.other = () => 2\n",
        "test/child.test.js": SPAWNING_TEST,
        "test/other.test.js":
          "const { other } = require('../src/other'); test('other', () => expect(other()).toBe(2))\n",
      },
    });
    workspace.succeed({ command: "npm", args: ["install", "--save-dev", `jest@${version}`] });
    installBurstci({ workspace, packages: ["core", "jest"] });
    workspace.commit();
  });

  test("a child process started with a copy of the test's environment is recorded", () => {
    const recorded = run({ mode: "all" });
    workspace.write({ files: { "src/data.txt": "data\n\n" } });
    const { tests } = run({ mode: "select" });
    expect(recorded.output).not.toContain("FAIL ");
    expect(tests).toEqual(["test/child.test.js"]);
  });
});
