import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci, type NodeVersion } from "../../helpers/workspace";

const JEST_VERSIONS: { version: string; node: NodeVersion; runtimeOption: string }[] = [
  { version: "27.5.1", node: "oldest", runtimeOption: "moduleLoader" },
  { version: "28.1.3", node: "current", runtimeOption: "runtime" },
  { version: "29.7.0", node: "current", runtimeOption: "runtime" },
  { version: "30.2.0", node: "current", runtimeOption: "runtime" },
];
const TEST_RESULT = /(?:PASS|FAIL) (test\/[a-z]+\.test\.js)/g;
const DOCBLOCK_TEST = `/**
 * @jest-environment node
 */
test('docblock', () => expect(require('../src/docblock.js')).toBe(3))
`;
const CUSTOM_RUNTIME = `const Runtime = require('jest-runtime').default
module.exports = class extends Runtime {
  constructor(...args) {
    super(...args)
    process.stderr.write('custom runtime in use\\n')
  }
}
`;
const SORTED_SEQUENCER = `const Sequencer = require('@jest/test-sequencer').default
module.exports = class extends Sequencer {
  sort(tests) {
    return [...tests].sort((left, right) => left.path.localeCompare(right.path))
  }
}
`;
const BROKEN_SETUP_CONFIG = `module.exports = require('@burstci/jest')({
  globalTeardown: '<rootDir>/teardown.js',
  testSequencer: '<rootDir>/sequencer.js',
  projects: [
    { displayName: 'broken', setupFiles: ['<rootDir>/test/broken-setup.js'], testMatch: ['<rootDir>/test/*.broken.js'] },
    { displayName: 'plain', setupFiles: ['<rootDir>/test/setup.js'], testMatch: ['<rootDir>/test/*.test.js'] },
  ],
}, { mode: process.env.FIXTURE_MODE })
`;

describe.each(JEST_VERSIONS)("jest $version runtime", ({ version, node, runtimeOption }) => {
  const workspace = createWorkspace({ name: `jest-runtime-${version}`, node });
  const run = ({ mode }: { mode: string }) => {
    const { output } = workspace.run({
      command: "npx",
      args: ["jest", "--verbose"],
      environment: { FIXTURE_MODE: mode },
    });
    return { output, tests: [...output.matchAll(TEST_RESULT)].map((match) => match[1]).sort() };
  };
  const restore = () => {
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    workspace.git({ args: ["clean", "-qfd", "-e", "node_modules", "-e", ".burstci"] });
  };
  const changeAndSelect = ({ files }: { files: Record<string, string> }) => {
    workspace.write({ files });
    const result = run({ mode: "select" });
    restore();
    return result;
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true }\n',
        "jest.config.js": `module.exports = require('@burstci/jest')({ setupFiles: ['./test/setup.js'], testMatch: ['<rootDir>/test/*.test.js'] }, { mode: process.env.FIXTURE_MODE })\n`,
        "test/setup.js": "global.answer = require('../src/answer.js')\n",
        "src/answer.js": "module.exports = 1\n",
        "src/docblock.js": "module.exports = 3\n",
        "src/plain.js": "module.exports = 2\n",
        "test/plain.test.js":
          "test('plain', () => expect(require('../src/plain.js') + global.answer).toBe(3))\n",
        "test/docblock.test.js": DOCBLOCK_TEST,
        "custom-runtime.js": CUSTOM_RUNTIME,
        ".gitignore": "node_modules/\n.burstci/\n",
      },
    });
    workspace.succeed({ command: "npm", args: ["install", "--save-dev", `jest@${version}`] });
    installBurstci({ workspace, packages: ["core", "jest"] });
    workspace.commit();
    run({ mode: "all" });
  });

  test("a test environment chosen in the file is recorded", () => {
    expect(run({ mode: "select" }).tests).toEqual([]);
    expect(changeAndSelect({ files: { "src/docblock.js": "module.exports = 4\n" } }).tests).toEqual(
      ["test/docblock.test.js"],
    );
  });

  test("a file read by setupFiles runs the tests that loaded it", () => {
    expect(changeAndSelect({ files: { "src/answer.js": "module.exports = 5\n" } }).tests).toEqual([
      "test/docblock.test.js",
      "test/plain.test.js",
    ]);
  });

  test("a custom runtime is kept and recorded", () => {
    workspace.write({
      files: {
        "jest.config.js": `module.exports = require('@burstci/jest')({ ${runtimeOption}: '<rootDir>/custom-runtime.js', setupFiles: ['./test/setup.js'], testMatch: ['<rootDir>/test/*.test.js'] }, { mode: process.env.FIXTURE_MODE })\n`,
      },
    });
    const { output } = run({ mode: "all" });
    restore();
    expect(output).toContain("custom runtime in use");
    expect(output).toContain("recorded dependencies of 2 test files");
  });

  test("a setup file that throws leaves nothing behind for later tests", () => {
    workspace.write({
      files: {
        "jest.config.js": BROKEN_SETUP_CONFIG,
        "sequencer.js": SORTED_SEQUENCER,
        "teardown.js":
          "module.exports = () => process.stdout.write('teardown sees ' + (process.env.BURSTCI_CURRENT_TESTS ?? 'no test') + '\\n')\n",
        "test/broken-setup.js": "throw new Error('broken setup')\n",
        "test/a.broken.js": "test('first', () => {})\n",
        "test/z.broken.js": "test('last', () => {})\n",
      },
    });
    const { output } = workspace.run({
      command: "npx",
      args: ["jest", "--runInBand"],
      environment: { FIXTURE_MODE: "all" },
    });
    restore();
    expect(output).toContain("broken setup");
    expect(output).toContain("teardown sees no test");
  });

  test("a tool that reads the config outside jest gets the config", () => {
    const { output } = workspace.run({
      command: "node",
      args: [
        "-e",
        "require('./jest.config.js')().then((config) => console.log('config read with ' + config.testMatch))",
      ],
      environment: { FIXTURE_MODE: "all" },
    });
    expect(output).toContain("config read with <rootDir>/test/*.test.js");
  });
});
