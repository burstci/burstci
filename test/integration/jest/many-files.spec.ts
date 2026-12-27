import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci, ranTests } from "../../helpers/workspace";

const FILE_COUNT = 1500;
const MODULE_DIRECTORY = "src/features/a-fairly-long-feature-name/with/a/deep/directory/structure";
const TEST_RESULT = /(?:PASS|FAIL) (src\/\S+\.test\.js)/g;

const moduleFiles = () =>
  Object.fromEntries(
    Array.from({ length: FILE_COUNT }, (_, index) => [
      [`${MODULE_DIRECTORY}/module${index}/index.js`, `module.exports = () => ${index}\n`],
      [
        `${MODULE_DIRECTORY}/module${index}/index.test.js`,
        `test('value', () => expect(require('./index')()).toBe(${index}))\n`,
      ],
    ]).flat(),
  );

describe("jest 30.2.0 with many test files", () => {
  const workspace = createWorkspace({ name: "jest-many-files", node: "current" });

  const run = ({ mode }: { mode: "all" | "select" }) => {
    const { output } = workspace.run({
      command: "npx",
      args: ["jest", "--maxWorkers=2"],
      environment: { FIXTURE_MODE: mode },
    });
    return { output, ...ranTests({ output, pattern: TEST_RESULT }) };
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true }\n',
        "jest.config.js":
          "module.exports = require('@burstci/jest')({ testEnvironment: 'node' }, { mode: process.env.FIXTURE_MODE })\n",
        ".gitignore": "node_modules/\n.burstci/\n",
        ...moduleFiles(),
      },
    });
    workspace.succeed({ command: "npm", args: ["install", "--save-dev", "jest@30.2.0"] });
    installBurstci({ workspace, packages: ["core", "jest"] });
    workspace.commit();
  });

  test("runs the one changed test when thousands are skipped", () => {
    run({ mode: "all" });
    workspace.append({
      file: `${MODULE_DIRECTORY}/module7/index.js`,
      content: "globalThis.changed = 1\n",
    });
    const { output, tests } = run({ mode: "select" });
    expect(output).not.toContain("E2BIG");
    expect(tests).toContain(`${MODULE_DIRECTORY}/module7/index.test.js`);
  });
});
