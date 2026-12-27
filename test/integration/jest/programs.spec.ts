import { beforeAll, describe, expect, test } from "vitest";
import {
  createWorkspace,
  installBurstci,
  type NodeVersion,
  ranTests,
} from "../../helpers/workspace";

const JEST_VERSIONS: { version: string; node: NodeVersion }[] = [
  { version: "27.5.1", node: "oldest" },
  { version: "30.2.0", node: "current" },
];
const TEST_RESULT = /(?:PASS|FAIL) .*?(test\/[a-z]+\.test\.js)/g;
const starting = ({ call }: { call: string }) =>
  `const { execFileSync, execSync } = require('child_process')
test('starts a program', () => expect(String(${call}).trim()).toBe('tea'))
`;
const GIT_IN_ITS_OWN_REPOSITORY = `const { execFileSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')
test('runs git', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'burstci-git-'))
  execFileSync('git', ['init', '-q'], { cwd })
  execFileSync(process.execPath, [path.resolve('shop/status.js')], { cwd })
})
`;
const TRANSFORM = `exports.process = (source) => {
  require('child_process').execFileSync('sh', ['-c', 'true'])
  return { code: source.replace('TRANSFORMED', '1') }
}
`;

const SLOW_TRANSFORM = `exports.processAsync = async (source) => {
  await new Promise((resolve) => setTimeout(resolve, 1000))
  return { code: source }
}
`;
const DURING_TRANSFORM = `const { execFileSync } = require('child_process')
test('starts a program during a transform', async () => {
  const later = import('../shop/later.mjs')
  await new Promise((resolve) => setTimeout(resolve, 300))
  execFileSync('sh', ['shop/print.sh'])
  await later
})
`;

describe.each(JEST_VERSIONS)("jest $version tests that start programs", ({ version, node }) => {
  const workspace = createWorkspace({ name: `jest-programs-${version}`, node });
  const run = ({ mode }: { mode: "all" | "select" }) =>
    ranTests({
      ...workspace.run({
        command: "npx",
        args: ["jest", "--runInBand"],
        environment: { FIXTURE_MODE: mode, NODE_OPTIONS: "--experimental-vm-modules" },
      }),
      pattern: TEST_RESULT,
    }).tests;

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true }\n',
        ".gitignore": "/node_modules/\n.burstci/\n",
        "jest.config.js":
          "module.exports = require('@burstci/jest')({ testEnvironment: 'node', globalTeardown: '<rootDir>/teardown.js', transform: { 'plain': '<rootDir>/transform.js', 'later': '<rootDir>/slow-transform.js' } }, { mode: process.env.FIXTURE_MODE })\n",
        "teardown.js":
          "module.exports = async () => { require('child_process').execFileSync('sh', ['shop/print.sh']) }\n",
        "transform.js": TRANSFORM,
        "slow-transform.js": SLOW_TRANSFORM,
        "shop/later.mjs": "export const later = 1\n",
        "shop/node_modules/kettle/index.js": "require('../../print.js')\n",
        "shop/tea.txt": "tea\n",
        "shop/print.js":
          "process.stdout.write(require('fs').readFileSync(require('path').join(__dirname, 'tea.txt'), 'utf8'))\n",
        "shop/status.js": "require('child_process').execFileSync('git', ['status'])\n",
        "shop/print.sh": "cat shop/tea.txt\n",
        "test/git.test.js": GIT_IN_ITS_OWN_REPOSITORY,
        "test/during.test.js": DURING_TRANSFORM,
        "test/folder.test.js": starting({
          call: "execFileSync('cat', null, { cwd: 'shop', input: 'tea' })",
        }),
        "test/installed.test.js": starting({
          call: "execFileSync(process.execPath, [require('path').resolve('shop/node_modules/kettle/index.js')], { env: null })",
        }),
        "test/long.test.js": starting({
          call: `execSync("cat shop/tea.txt && echo '${" ".repeat(5000)}'")`,
        }),
        "test/named.test.js": starting({ call: "execSync('cat shop/tea.txt')" }),
        "test/plain.test.js": "test('plain', () => expect(TRANSFORMED).toBe(1))\n",
        "test/shell.test.js": starting({ call: "execFileSync('sh', ['shop/print.sh'])" }),
        "test/stripped.test.js": starting({
          call: "execFileSync(process.execPath, ['shop/print.js'], { env: { PATH: process.env.PATH } })",
        }),
      },
    });
    workspace.succeed({ command: "npm", args: ["install", "--save-dev", `jest@${version}`] });
    installBurstci({ workspace, packages: ["core", "jest"] });
    workspace.commit();
    expect(run({ mode: "all" })).toHaveLength(9);
  });

  test("only tests that start a shell script always run", () => {
    expect(run({ mode: "select" })).toEqual(["test/during.test.js", "test/shell.test.js"]);
  });

  test("a change to a file a program read runs the tests that started it", () => {
    workspace.write({ files: { "shop/tea.txt": "tea\n\n" } });
    expect(run({ mode: "select" })).toEqual([
      "test/during.test.js",
      "test/installed.test.js",
      "test/long.test.js",
      "test/named.test.js",
      "test/shell.test.js",
      "test/stripped.test.js",
    ]);
  });
});
