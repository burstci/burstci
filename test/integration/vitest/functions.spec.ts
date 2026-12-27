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
  "src/tool.js": "#!/usr/bin/env node\nexport const tool = () => 1\n",
  "test/total.test.ts": `${VITEST}import { total } from '../src/cart'
test('total', () => { expect(total(2)).toBe(4) })
`,
  "test/discount.test.ts": `${VITEST}import { discount } from '../src/cart'
test('discount', () => { expect(discount(2)).toBe(1) })
`,
  "test/import.test.ts": `${VITEST}import * as cart from '../src/cart'
test('import', () => { expect(Object.keys(cart)).toHaveLength(4) })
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
  "test/tool.test.ts": `${VITEST}import { tool } from '../src/tool'
test('tool', () => { expect(tool()).toBe(1) })
`,
};

const CONFIG = `import { defineConfig } from 'vitest/config'
import burstci from '@burstci/vitest'
export default defineConfig({ plugins: [burstci({ mode: process.env.FIXTURE_MODE })] })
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
