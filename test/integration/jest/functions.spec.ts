import { beforeAll, describe, expect, test } from "vitest";
import {
  createWorkspace,
  installBurstci,
  type NodeVersion,
  ranTests,
} from "../../helpers/workspace";
import { CART, CONFIG, config, FILES } from "./helpers/functions-fixture";

const JEST_VERSIONS: { version: string; node: NodeVersion }[] = [
  { version: "27.5.1", node: "oldest" },
  { version: "28.1.3", node: "current" },
  { version: "29.7.0", node: "current" },
  { version: "30.2.0", node: "current" },
];
const TEST_RESULT = /(?:PASS|FAIL) .*?(test\/[a-z]+\.test\.js)/g;

const WHOLE_FILE = ["test/read.test.js", "test/spawn.test.js", "test/thread.test.js"];
const CART_TESTS = [
  "test/discount.test.js",
  "test/import.test.js",
  "test/read.test.js",
  "test/spawn.test.js",
  "test/text.test.js",
  "test/thread.test.js",
  "test/total.test.js",
];

describe.each(JEST_VERSIONS)("jest $version functions", ({ version, node }) => {
  const workspace = createWorkspace({ name: `jest-functions-${version}`, node });
  const run = ({
    mode,
    args = [],
    environment = {},
  }: {
    mode: string;
    args?: string[];
    environment?: Record<string, string>;
  }) => {
    const { output } = workspace.run({
      command: "npx",
      args: ["jest", "--verbose", ...args],
      environment: { FIXTURE_MODE: mode, ...environment },
    });
    return { output, ...ranTests({ output, pattern: TEST_RESULT }) };
  };
  const select = ({
    file = "src/cart.js",
    from,
    to,
    args,
  }: {
    file?: keyof typeof FILES;
    from: string;
    to: string;
    args?: string[];
  }) => {
    workspace.write({ files: { [file]: FILES[file].replace(from, to) } });
    const result = run({ mode: "select", args });
    workspace.write({ files: { [file]: FILES[file] } });
    return result;
  };
  const recordWith = ({ settings }: { settings: string }) => {
    workspace.write({ files: { "jest.config.js": settings } });
    return run({ mode: "all" });
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true }\n',
        ".gitignore": "node_modules/\n.burstci/\n",
        "jest.config.js": CONFIG,
        ...FILES,
      },
    });
    workspace.succeed({ command: "npm", args: ["install", "--save-dev", `jest@${version}`] });
    installBurstci({ workspace, packages: ["core", "jest"] });
    workspace.commit();
    const { output } = run({ mode: "all" });
    expect(output).not.toContain("FAIL ");
    expect(output).not.toContain("recording problem");
  });

  test("a change inside a function runs the tests that called it", () => {
    const { tests, output } = select({ from: "price - 1", to: "price - 1 * 1" });
    expect(tests).toEqual(["test/discount.test.js", ...WHOLE_FILE]);
    expect(output).toContain("function:src/cart.js#1");
  });

  test("a change inside a one-line arrow function runs the tests that called it", () => {
    const { tests } = select({ from: "price * rate", to: "rate * price" });
    expect(tests).toEqual([...WHOLE_FILE, "test/total.test.js"]);
  });

  test("a change inside a function runs the tests that read its text", () => {
    const { tests } = select({ from: "new Error(reason)", to: "Error(reason)" });
    expect(tests).toEqual([
      "test/read.test.js",
      "test/spawn.test.js",
      "test/text.test.js",
      "test/thread.test.js",
    ]);
  });

  test("a change outside functions runs every test that loads the file", () => {
    expect(select({ from: "'./rate'", to: '"./rate"' }).tests).toEqual(CART_TESTS);
    expect(select({ file: "src/rate.js", from: "2", to: "1 + 1" }).tests).toEqual(CART_TESTS);
  });

  test("a file that no transform matches is followed by function", () => {
    const calls = { file: "src/plain.cjs", from: "=> 1", to: "=> 1 * 1" } as const;
    expect(select(calls).tests).toEqual(["test/plain.test.js"]);
    expect(select({ ...calls, from: "=> 2", to: "=> 3" }).tests).toEqual([]);
  });

  test("a change to a file the transform reads runs every test that loads the result", () => {
    workspace.write({ files: { "transformers/label.txt": "two\n" } });
    const { tests } = select({
      file: "src/label.js",
      from: "return text",
      to: "return String(text)",
    });
    workspace.write({ files: { "transformers/label.txt": "one\n" } });
    expect(tests).toEqual(["test/exports.test.js", "test/label.test.js"]);
  });

  test("a coverage run selects every test that loads the changed file", () => {
    const { tests } = select({ from: "price - 1", to: "price - 1 * 1", args: ["--coverage"] });
    expect(tests).toEqual(CART_TESTS);
  });

  test("an error in a function points at its place in the source", () => {
    workspace.write({
      files: {
        "test/fail.test.js":
          "const { fail } = require('../src/cart')\ntest('fail', () => fail('no stock'))\n",
        "test/raw.test.js":
          "const { broken } = require('../src/broken.cjs')\ntest('raw', () => broken())\n",
        "src/broken.cjs": "\nexports.broken = () => null.stock\n",
      },
    });
    const { output } = run({ mode: "all", args: ["test/fail.test.js", "test/raw.test.js"] });
    ["test/fail.test.js", "test/raw.test.js", "src/broken.cjs"].forEach((file) => {
      workspace.remove({ file });
    });
    run({ mode: "all" });
    expect(output).toContain(`src/cart.js:8:${CART.split("\n")[7].indexOf("new Error") + 1}`);
    expect(output).toContain("src/broken.cjs:2:29");
  });

  test("a run of some tests in a file counts whole files", () => {
    run({ mode: "all", args: ["--testNamePattern", "total"] });
    const { tests } = select({ from: "price - 1", to: "price - 1 * 1" });
    run({ mode: "all" });
    expect(tests).toEqual(CART_TESTS);
  });

  test("a transform that fails on the probes gets the source as it is", () => {
    const { output } = run({ mode: "all", environment: { REFUSE_PROBES: "1" } });
    const { tests } = select({
      file: "src/label.js",
      from: "return text",
      to: "return String(text)",
    });
    run({ mode: "all" });
    expect(output).not.toContain("FAIL ");
    expect(tests).toEqual(["test/exports.test.js", "test/label.test.js"]);
  });

  test("the default transform and a preset are followed by function", () => {
    const change = { from: "price * rate", to: "rate * price" };
    const labels = "'<rootDir>/test/(label|exports)'";
    const skipLabels = ` testPathIgnorePatterns: [${labels}],`;
    recordWith({ settings: config({ settings: skipLabels }) });
    const byDefault = select(change);
    workspace.write({
      files: {
        "preset/jest-preset.js": `module.exports = { transform: { '\\\\.js$': 'babel-jest' } }\n`,
      },
    });
    recordWith({ settings: config({ settings: `${skipLabels} preset: '<rootDir>/preset',` }) });
    const withPreset = select(change);
    recordWith({ settings: CONFIG });
    expect(byDefault.tests).toEqual([...WHOLE_FILE, "test/total.test.js"]);
    expect(withPreset.tests).toEqual([...WHOLE_FILE, "test/total.test.js"]);
  });
});
