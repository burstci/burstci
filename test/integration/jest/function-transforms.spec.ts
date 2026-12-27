import { beforeAll, describe, expect, test } from "vitest";
import {
  createWorkspace,
  installBurstci,
  type NodeVersion,
  ranTests,
} from "../../helpers/workspace";
import { CART, config, FILES } from "./helpers/functions-fixture";

const JEST_VERSIONS: { version: string; node: NodeVersion }[] = [
  { version: "27.5.1", node: "current" },
  { version: "30.2.0", node: "current" },
];
const TEST_RESULT = /(?:PASS|FAIL) .*?(test\/[a-z]+\.test\.js)/g;

const CALLERS = ["test/read.test.js", "test/text.test.js", "test/total.test.js"];
const LOADERS = ["test/discount.test.js", "test/import.test.js", ...CALLERS];
const KEPT_TESTS = "testMatch: ['<rootDir>/test/(discount|fail|import|read|text|total).test.js'],";

describe.each(JEST_VERSIONS)("jest $version function transforms", ({ version, node }) => {
  const workspace = createWorkspace({ name: `jest-function-transforms-${version}`, node });
  const run = ({ mode, args = [] }: { mode: string; args?: string[] }) => {
    const { output } = workspace.run({
      command: "npx",
      args: ["jest", ...args],
      environment: { FIXTURE_MODE: mode },
    });
    return { output, ...ranTests({ output, pattern: TEST_RESULT }) };
  };
  const selectedWith = ({ settings }: { settings: string }) => {
    workspace.write({
      files: { "jest.config.js": config({ settings: `${KEPT_TESTS} ${settings}` }) },
    });
    const { output } = run({ mode: "all" });
    workspace.write({
      files: { "src/cart.js": CART.replace("price * rate", "rate * price") },
    });
    const { tests } = run({ mode: "select" });
    workspace.write({ files: { "src/cart.js": CART } });
    expect(output).not.toContain("FAIL ");
    expect(output).not.toContain("recording problem");
    return { tests };
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true }\n',
        ".gitignore": "node_modules/\n.burstci/\n",
        "jest.config.js": config(),
        "preset/jest-preset.js": "module.exports = { transform: { '\\\\.js$': 'babel-jest' } }\n",
        "exported/jest-preset.js":
          "exports.default = require('../preset/jest-preset')\nexports.__esModule = true\n",
        "environments/cart.js": `const node = require('jest-environment-node')
const { total } = require('../src/cart')
module.exports = class extends (node.TestEnvironment ?? node) {
  setup = async () => { this.global.price = total(1) }
}
`,
        "hidden/jest-preset.cjs": "module.exports = {}\n",
        ...FILES,
      },
    });
    workspace.succeed({ command: "npm", args: ["install", "--save-dev", `jest@${version}`] });
    installBurstci({ workspace, packages: ["core", "jest"] });
    workspace.commit();
  });

  test("the default transform is followed by function", () => {
    expect(selectedWith({ settings: "" }).tests).toEqual(CALLERS);
  });

  test("a preset is followed by function", () => {
    ["<rootDir>/preset", "./preset/jest-preset.js", "<rootDir>/exported"].forEach((preset) => {
      expect(selectedWith({ settings: `preset: '${preset}'` }).tests).toEqual(CALLERS);
    });
  });

  test("a preset burstci cannot read counts whole files", () => {
    const hidden = "preset: '<rootDir>/hidden',";
    const own = `${hidden} transform: { '\\\\.js$': 'babel-jest' }`;
    expect(selectedWith({ settings: hidden }).tests).toEqual(LOADERS);
    expect(selectedWith({ settings: own }).tests).toEqual(CALLERS);
  });

  test("a transform that checks types gets the source as it is", () => {
    const transformer = "<rootDir>/transformers/ts-jest";
    const checked = `transform: { '\\\\.js$': '${transformer}' }`;
    const isolated = `transform: { '\\\\.js$': ['${transformer}', { isolatedModules: true }] }`;
    expect(selectedWith({ settings: checked }).tests).toEqual(LOADERS);
    expect(selectedWith({ settings: isolated }).tests).toEqual(LOADERS);
  });

  test("a file the test environment also loads counts as a whole", () => {
    const settings = "testEnvironment: '<rootDir>/environments/cart.js'";
    expect(selectedWith({ settings }).tests).toEqual(LOADERS);
  });

  test.each([false, true])("errors point at the source with inline source map %s", (inline) => {
    const transformer = "<rootDir>/transformers/text-map.js";
    const settings = `transform: { '\\\\.js$': ['${transformer}', { inline: ${inline} }] }`;
    const { tests } = selectedWith({ settings });
    workspace.write({
      files: {
        "test/fail.test.js":
          "const { fail } = require('../src/cart')\ntest('fail', () => fail('no stock'))\n",
      },
    });
    const { output } = run({ mode: "all", args: ["test/fail.test.js"] });
    workspace.remove({ file: "test/fail.test.js" });
    expect(tests).toEqual(CALLERS);
    expect(output).toContain(`src/cart.js:8:${CART.split("\n")[7].indexOf("new Error") + 1}`);
  });
});

describe("jest 27.5.1 functions on the oldest Node", () => {
  const workspace = createWorkspace({ name: "jest-functions-oldest-node", node: "oldest" });

  test("whole files count where burstci cannot see what loads outside the tests", () => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true }\n',
        ".gitignore": "node_modules/\n.burstci/\n",
        "jest.config.js": config({ settings: KEPT_TESTS }),
        ...FILES,
      },
    });
    workspace.succeed({ command: "npm", args: ["install", "--save-dev", "jest@27.5.1"] });
    installBurstci({ workspace, packages: ["core", "jest"] });
    workspace.commit();
    workspace.run({ command: "npx", args: ["jest"], environment: { FIXTURE_MODE: "all" } });
    workspace.write({ files: { "src/cart.js": CART.replace("price * rate", "rate * price") } });
    const { output } = workspace.run({
      command: "npx",
      args: ["jest"],
      environment: { FIXTURE_MODE: "select" },
    });
    expect(ranTests({ output, pattern: TEST_RESULT }).tests).toEqual(LOADERS);
  });
});
