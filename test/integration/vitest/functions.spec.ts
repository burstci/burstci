import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci } from "../../helpers/workspace";
import { runVitest, VITEST_VERSIONS } from "./helpers/session";

const CART = `"use client"
import { rate } from './rate'
export const total = (price: number): number => price * rate
export function discount(price: number) {
  const reduced = price - 1
  return reduced
}
export const fail = (reason: string) => { throw new Error(reason) }
export const parse = (text: string) => JSON.parse(text)
`;

const VITEST = "import { test, expect, vi } from 'vitest'\n";

const FILES = {
  "src/cart.ts": CART,
  "src/rate.ts": "export const rate = 2\n",
  "src/empty.ts": "",
  "src/tool.js": "#!/usr/bin/env node\nexport const tool = () => 1\n",
  "test/total.test.ts": `${VITEST}import { total } from '../src/cart'
test('total', () => { expect(total(2)).toBe(4) })
`,
  "test/discount.test.ts": `${VITEST}import { discount } from '../src/cart'
test('discount', () => { expect(discount(2)).toBe(1) })
`,
  "test/import.test.ts": `${VITEST}import * as cart from '../src/cart'
import * as empty from '../src/empty'
test('import', () => { expect(Object.keys({ ...cart, ...empty })).toHaveLength(4) })
`,
  "test/raw.test.ts": `${VITEST}import { discount } from '../src/cart'
import source from '../src/cart.ts?raw'
test('raw', () => { expect(discount(2)).toBe(1); expect(source).toContain('total') })
`,
  "test/spawn.test.ts": `${VITEST}import { execFileSync } from 'node:child_process'
import { discount } from '../src/cart'
test('spawn', () => { execFileSync(process.execPath, ['--version']); expect(discount(2)).toBe(1) })
`,
  "test/text.test.ts": `${VITEST}import { parse } from '../src/cart'
test('text', () => {
  expect(parse.toString()).not.toContain('burstci')
  vi.useFakeTimers()
  expect(parse('1')).toBe(1)
  expect(vi.getTimerCount()).toBe(0)
  vi.useRealTimers()
})
`,
  "test/shown.test.ts": `${VITEST}import { fail } from '../src/cart'
test('shown', () => { expect(String(fail)).toContain('Error') })
`,
  "test/tool.test.ts": `${VITEST}import fs from 'node:fs'
import { tool } from '../src/tool'
import { made } from '/made/module.ts'
test('tool', () => {
  expect(tool() + made()).toBe(2)
  if (process.env.EDIT_WHILE_RUNNING)
    fs.writeFileSync('src/tool.js', 'export const added = () => 2\\nexport const tool = () => 1\\n')
})
`,
};

const CONFIG = `import { defineConfig } from 'vitest/config'
import * as vite from 'vite'
import burstci from '@burstci/vitest'
export default defineConfig({
  plugins: [
    burstci({ mode: process.env.FIXTURE_MODE }),
    {
      name: 'made',
      enforce: 'pre',
      resolveId: (id) => (id === '/made/module.ts' ? id : undefined),
      load: (id) => (id === '/made/module.ts' ? 'export const made = () => 1' : undefined),
    },
  ],
  [vite.rolldownVersion ? 'oxc' : 'esbuild']: { target: 'es2019' },
})
`;

const WHOLE_FILE = ["test/raw.test.ts", "test/spawn.test.ts"];
const CART_TESTS = [
  "test/discount.test.ts",
  "test/import.test.ts",
  "test/raw.test.ts",
  "test/shown.test.ts",
  "test/spawn.test.ts",
  "test/text.test.ts",
  "test/total.test.ts",
];

describe.each(VITEST_VERSIONS)("vitest $version functions", ({ version, node }) => {
  const workspace = createWorkspace({ name: `vitest-functions-${version}`, node });
  const selectWith = ({
    file = "src/cart.ts",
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
    const result = runVitest({ workspace, mode: "select", args });
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    return result;
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        "vitest.config.ts": CONFIG,
        ".gitignore": "node_modules/\n.burstci/\n",
        ...FILES,
      },
    });
    workspace.succeed({
      command: "npm",
      args: ["install", "--save-dev", "--legacy-peer-deps", `vitest@${version}`],
    });
    installBurstci({ workspace, packages: ["core", "vitest"] });
    workspace.commit();
    expect(runVitest({ workspace, mode: "select" }).tests).toHaveLength(8);
    const { output } = runVitest({ workspace, mode: "all" });
    expect(output).toContain("8 passed");
    expect(output).not.toContain("recording problem");
  });

  test("a change inside a function runs the tests that called it", () => {
    const { tests, output } = selectWith({ from: "price - 1", to: "price - 1 * 1" });
    expect(tests).toEqual(["test/discount.test.ts", ...WHOLE_FILE]);
    expect(output).toContain("function:src/cart.ts#1");
  });

  test("a change inside a one-line arrow function runs the tests that called it", () => {
    const { tests } = selectWith({ from: "price * rate", to: "rate * price" });
    expect(tests).toEqual([...WHOLE_FILE, "test/total.test.ts"]);
  });

  test("a change inside a function runs the tests that read its text", () => {
    const { tests } = selectWith({ from: "new Error(reason)", to: "Error(reason)" });
    expect(tests).toEqual(["test/raw.test.ts", "test/shown.test.ts", "test/spawn.test.ts"]);
  });

  test("a change in a file with a hashbang runs the tests that called the function", () => {
    const { tests, output } = selectWith({ file: "src/tool.js", from: "=> 1", to: "=> 1 * 1" });
    expect(tests).toEqual(["test/tool.test.ts"]);
    expect(output).toContain("function:src/tool.js#0");
  });

  test("a change outside functions runs every test that loads the file", () => {
    expect(selectWith({ from: "'./rate'", to: '"./rate"' }).tests).toEqual(CART_TESTS);
    expect(selectWith({ file: "src/rate.ts", from: "2", to: "1 + 1" }).tests).toEqual(CART_TESTS);
  });

  test("a coverage run selects every test that loads the changed file", () => {
    const { output } = selectWith({
      from: "price - 1",
      to: "price - 1 * 1",
      args: ["--coverage.enabled"],
    });
    expect(output).toContain("running 7 of 8 test files");
  });

  test("a run of some tests in a file counts whole files", () => {
    runVitest({ workspace, mode: "all", args: ["-t", "total"] });
    const { tests } = selectWith({ from: "price - 1", to: "price - 1 * 1" });
    expect(tests).toEqual(CART_TESTS);
    runVitest({ workspace, mode: "all" });
  });

  test("a file edited while the tests run counts as a whole", () => {
    runVitest({ workspace, mode: "all", environment: { EDIT_WHILE_RUNNING: "1" } });
    workspace.write({
      files: {
        "src/tool.js": "export const added = () => 2\nexport const tool = () => 1 * 1\n",
      },
    });
    const { tests } = runVitest({ workspace, mode: "select" });
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    runVitest({ workspace, mode: "all" });
    expect(tests).toEqual(["test/tool.test.ts"]);
  });

  test("a pool that cannot be recorded runs the code without probes", () => {
    const { output } = runVitest({ workspace, mode: "all", args: ["--pool=vmThreads"] });
    expect(output).toContain("8 passed");
    runVitest({ workspace, mode: "all" });
  });

  test.skipIf(version === "3.1.0")("a project without the plugin counts whole files", () => {
    workspace.write({
      files: {
        "vitest.plain.config.ts":
          "export default { test: { name: 'plain', dir: 'test', exclude: ['**/tool.test.ts'] } }\n",
        "vitest.config.ts": CONFIG.replace(
          "  [vite",
          "  test: { projects: ['./vitest.plain.config.ts', { extends: true, test: { name: 'probed' } }] },\n  [vite",
        ),
      },
    });
    const { output } = runVitest({ workspace, mode: "all" });
    workspace.write({ files: { "src/cart.ts": CART.replace("price - 1", "price - 1 * 1") } });
    const { tests } = runVitest({ workspace, mode: "select" });
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    runVitest({ workspace, mode: "all" });
    expect(output).toContain("15 passed");
    expect(tests).toEqual(CART_TESTS);
  });

  test("an error in a function points at its place in the source", () => {
    workspace.write({
      files: {
        "test/fail.test.ts": `${VITEST}import { fail } from '../src/cart'\ntest('fail', () => { fail('no stock') })\n`,
      },
    });
    const { output } = runVitest({ workspace, mode: "all", args: ["test/fail.test.ts"] });
    workspace.remove({ file: "test/fail.test.ts" });
    const column = CART.split("\n")[7].indexOf("new Error") + 1;
    expect(output).toContain(`src/cart.ts:8:${column}`);
  });
});
