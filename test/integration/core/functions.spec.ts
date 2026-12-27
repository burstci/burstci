import fs from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci, ranTests } from "../../helpers/workspace";
import { RUNNER } from "./helpers/fixture";
import { CORE_VERSIONS } from "./helpers/session";

const CALCULATOR = `export const add = ({ left, right }) => {
  const sum = left + right
  return sum
}

export const multiply = ({ left, right }) => {
  const product = left * right
  return product
}

export const negate = ({ value }) => -value

export function strict(value) {
  "use strict"
  return value
}

export const scale = 1
`;

const SOURCES = {
  "src/calculator.mjs": CALCULATOR,
  "src/label.mts": "export const label = (value: number): string => {\n  return '#' + value\n}\n",
  "src/worker.mjs": "export const worker = 1\n",
  "src/legacy.cjs": "module.exports = { legacy: () => 1 }\nreturn\n",
};

const OUTSIDE_MODULE =
  "const outside = path.join(os.tmpdir(), 'burstci-functions-outside.mjs')\nfs.writeFileSync(outside, 'export const outside = () => {\\n  return 1\\n}\\n')\nassert.equal((await import(outside)).outside(), 1)\n";

const TESTS = {
  "test/add.test.mjs":
    "import assert from 'node:assert'\nimport { add, negate } from '../src/calculator.mjs'\nassert.equal(add({ left: 1, right: negate({ value: 2 }) }), -1)\nassert.equal(add({ left: 1, right: 1 }), 2)\n",
  "test/formats.test.mjs":
    "import assert from 'node:assert'\nimport { createRequire } from 'node:module'\nassert.equal(createRequire(import.meta.url)('../src/legacy.cjs').legacy(), 1)\nif (process.features.typescript) assert.equal((await import('../src/label.mts')).label(1), '#1')\n",
  "test/import-only.test.mjs": "import '../src/calculator.mjs'\n",
  "test/multiply.test.mjs": `import assert from 'node:assert'\nimport fs from 'node:fs'\nimport os from 'node:os'\nimport path from 'node:path'\nimport { multiply, strict } from '../src/calculator.mjs'\nassert.equal(multiply({ left: 2, right: 3 }), strict(6))\n${OUTSIDE_MODULE}`,
  "test/source.test.mjs":
    "import assert from 'node:assert'\nimport fs from 'node:fs'\nassert.match(fs.readFileSync('src/calculator.mjs', 'utf8'), /export/)\n",
  "test/spawn.test.mjs":
    "import { spawnSync } from 'node:child_process'\nimport { multiply } from '../src/calculator.mjs'\nmultiply({ left: 1, right: 1 })\nspawnSync(process.execPath, ['--version'])\n",
  "test/tools.test.mjs":
    "import { execSync } from 'node:child_process'\nimport { multiply } from '../src/calculator.mjs'\nmultiply({ left: 1, right: 1 })\nexecSync('cat .gitignore | wc -l')\n",
  "test/wildcard.test.mjs":
    "import { execSync } from 'node:child_process'\nimport { multiply } from '../src/calculator.mjs'\nmultiply({ left: 1, right: 1 })\nexecSync('cat src/*.mjs')\n",
  "test/worker.test.mjs":
    "import { Worker } from 'node:worker_threads'\nimport { multiply } from '../src/calculator.mjs'\nmultiply({ left: 1, right: 1 })\nnew Worker(new URL('../src/worker.mjs', import.meta.url))\n",
};

const WHOLE_FILE_TESTS = [
  "test/source.test.mjs",
  "test/spawn.test.mjs",
  "test/wildcard.test.mjs",
  "test/worker.test.mjs",
];
const ALL_TESTS = Object.keys(TESTS).sort();
const CALCULATOR_TESTS = ALL_TESTS.filter((test) => test !== "test/formats.test.mjs");

describe.each(CORE_VERSIONS)("core functions on the $name Node", ({ name, node }) => {
  const workspace = createWorkspace({ name: `core-functions-${name}`, node });
  const hasLoadHooks = name === "latest";

  const run = ({
    mode,
    environment = {},
  }: {
    mode: "all" | "select";
    environment?: Record<string, string>;
  }) => {
    const { output } = workspace.run({
      command: "node",
      args: ["runner.mjs"],
      environment: { FIXTURE_MODE: mode, ...environment },
    });
    return { output, ...ranTests({ output }) };
  };

  const changed = ({
    from,
    to,
    environment,
  }: {
    from: string;
    to: string;
    environment?: Record<string, string>;
  }) => {
    workspace.write({ files: { "src/calculator.mjs": CALCULATOR.replace(from, to) } });
    const result = run({ mode: "select", environment });
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    return result;
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        ".gitignore": "node_modules/\n.burstci/\n",
        "runner.mjs": fs.readFileSync(RUNNER, "utf8"),
        ...SOURCES,
        ...TESTS,
      },
    });
    installBurstci({ workspace, packages: ["core"] });
    workspace.commit();
    expect(run({ mode: "all" }).tests).toEqual(ALL_TESTS);
  });

  test("a change inside a function runs the tests that called it", () => {
    const { tests, output } = changed({ from: "left + right", to: "right + left" });
    expect(tests).toEqual(
      hasLoadHooks ? ["test/add.test.mjs", ...WHOLE_FILE_TESTS] : CALCULATOR_TESTS,
    );
    if (hasLoadHooks) expect(output).toContain("function:src/calculator.mjs#0");
  });

  test("covering whole files runs every test that called a function of the changed file", () => {
    const { tests } = changed({
      from: "left + right",
      to: "right + left",
      environment: { NARROWING: "called-files" },
    });
    expect(tests).toEqual(
      hasLoadHooks
        ? CALCULATOR_TESTS.filter((test) => test !== "test/import-only.test.mjs")
        : CALCULATOR_TESTS,
    );
  });

  test("a change inside a one-line arrow function runs the tests that called it", () => {
    const { tests } = changed({ from: "-value", to: "0 - value" });
    expect(tests).toEqual(
      hasLoadHooks ? ["test/add.test.mjs", ...WHOLE_FILE_TESTS] : CALCULATOR_TESTS,
    );
  });

  test("a line added inside a function runs the tests that called it", () => {
    const { tests } = changed({
      from: "  return product",
      to: "  const checked = product\n  return checked",
    });
    expect(tests).toEqual(
      hasLoadHooks
        ? ["test/multiply.test.mjs", ...WHOLE_FILE_TESTS, "test/tools.test.mjs"].sort()
        : CALCULATOR_TESTS,
    );
  });

  test("a change after a directive runs the tests that called the function", () => {
    const { tests, output } = changed({ from: "  return value", to: "  return value * 1" });
    expect(tests).toEqual(
      hasLoadHooks ? ["test/multiply.test.mjs", ...WHOLE_FILE_TESTS] : CALCULATOR_TESTS,
    );
    if (hasLoadHooks) expect(output).toContain("function:src/calculator.mjs#3");
  });

  test("a change outside functions runs every test that loads the file", () => {
    expect(changed({ from: "scale = 1", to: "scale = 2" }).tests).toEqual(CALCULATOR_TESTS);
  });

  test("a file that no longer parses runs every test that loads it", () => {
    expect(changed({ from: "return sum", to: "return sum +" }).tests).toEqual(CALCULATOR_TESTS);
  });

  test("a change in a TypeScript file runs the tests that called it", () => {
    workspace.write({ files: { "src/label.mts": SOURCES["src/label.mts"].replace("#", "no. ") } });
    const { tests, output } = run({ mode: "select" });
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    expect(tests).toEqual(hasLoadHooks ? ["test/formats.test.mjs"] : []);
    if (hasLoadHooks) expect(output).toContain("function:src/label.mts#0");
  });

  test("a change in a CommonJS function runs the tests that called it", () => {
    workspace.write({ files: { "src/legacy.cjs": SOURCES["src/legacy.cjs"].replace("1", "2") } });
    const { tests, output } = run({ mode: "select" });
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    expect(tests).toEqual(["test/formats.test.mjs"]);
    expect(output).toContain(hasLoadHooks ? "function:src/legacy.cjs#0" : "read:src/legacy.cjs");
  });
});
