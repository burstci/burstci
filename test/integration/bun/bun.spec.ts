import fs from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { writtenSelectionReports } from "../../helpers/selection-report";
import { burstciLine, createWorkspace, installBurstci } from "../../helpers/workspace";
import { SUMMARY_LINE } from "./helpers/summary";

const MATH = `export const add = (left: number, right: number) => {
  const sum = left + right
  return sum
}

export const multiply = (left: number, right: number) => {
  const product = left * right
  return product
}
`;

describe("bun", () => {
  const workspace = createWorkspace({ name: "bun", node: "current" });
  const run = ({ mode, isolate = false }: { mode: "all" | "select"; isolate?: boolean }) => {
    const testFiles = fs
      .readdirSync(workspace.inside({ file: "test" }).filePath)
      .sort()
      .map((fileName) => `./test/${fileName}`);
    const { output } = workspace.run({
      command: "bun",
      args: ["test", ...(isolate ? ["--isolate"] : []), ...testFiles],
      environment: { FIXTURE_MODE: mode },
    });
    return {
      output,
      summary: [...output.matchAll(SUMMARY_LINE)].map((match) => match[1]).join(" "),
    };
  };

  const restore = () => {
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    workspace.git({ args: ["clean", "-qfd", "-e", "node_modules", "-e", ".burstci"] });
  };
  const changeAndSelect = ({
    write = {},
    append = {},
  }: {
    write?: Record<string, string>;
    append?: Record<string, string>;
  }) => {
    workspace.write({ files: write });
    Object.entries(append).forEach(([file, content]) => {
      workspace.append({ file, content });
    });
    const result = run({ mode: "select" });
    restore();
    return result;
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        "src/a.ts": "export const a = () => 1\n",
        "src/b.ts": `import fs from 'node:fs'
export const b = () => fs.readFileSync(new URL('./data.json', import.meta.url), 'utf8').length
`,
        "src/data.json": '{"x":1}\n',
        "src/identity.ts": "export const identity = <T>(value: T): T => value\n",
        "src/math.ts": MATH,
        "test/0-spawn.test.ts":
          "import { test, expect } from 'bun:test'\nimport { multiply } from '../src/math'\ntest('spawn', () => expect(Bun.spawnSync(['true']).exitCode + typeof multiply).toBe('0function'))\n",
        "test/math-add.test.ts":
          "import { test, expect } from 'bun:test'\nimport { add } from '../src/math'\ntest('add', () => expect(add(1, 2)).toBe(3))\n",
        "test/math-multiply.test.ts":
          "import { test, expect } from 'bun:test'\nimport { multiply } from '../src/math'\ntest('multiply', () => expect(multiply(2, 3)).toBe(6))\n",
        "test/a.test.ts":
          "import { test, expect } from 'bun:test'\nimport { named } from 'common-js-package'\nimport { a } from '../src/a'\nimport { identity } from '../src/identity'\ntest('a', () => expect(identity(a()) + named()).toBe(2))\n",
        "test/b.test.ts":
          "import { test, expect } from 'bun:test'\nimport { b } from '../src/b'\ntest('b', () => expect(b()).toBeGreaterThan(0))\n",
        "test/c.test.ts":
          "import { test, expect } from 'bun:test'\nimport { a } from '../src/a'\ntest('c', async () => { const m = await import('../src/b'); expect(a() + m.b()).toBeGreaterThan(1) })\n",
        "burstci.ts":
          'import burstci from "@burstci/bun";\nawait burstci({ mode: process.env.FIXTURE_MODE });\n',
        "bunfig.toml": '[test]\npreload = ["./burstci.ts"]\n',
        ".gitignore": "node_modules/\n.burstci/\n",
      },
    });
    installBurstci({ workspace, packages: ["core", "bun"] });
    workspace.write({
      files: {
        "node_modules/common-js-package/package.json":
          '{ "name": "common-js-package", "main": "index.js" }\n',
        "node_modules/common-js-package/index.js": "exports.named = () => 1\n",
      },
    });
    workspace.commit();
  });

  test("record runs every test", () => {
    expect(run({ mode: "all" }).summary).toBe("6 pass 0 fail");
  });

  test("no change runs only the test that spawns a subprocess", () => {
    expect(run({ mode: "select" }).summary).toBe("1 pass 5 skip 0 fail");
    expect(writtenSelectionReports({ workspace }).reports).toContainEqual(
      expect.objectContaining({ testTool: "bun", mode: "select" }),
    );
  });

  test.each<{
    title: string;
    write?: Record<string, string>;
    append?: Record<string, string>;
    summary: string;
  }>([
    {
      title: "src/b.ts runs b, c, and the test that spawns",
      append: { "src/b.ts": "globalThis.changed = 1\n" },
      summary: "3 pass 3 skip 0 fail",
    },
    {
      title: "data.json read at runtime runs b, c, and the test that spawns",
      write: { "src/data.json": '{"x":2}\n' },
      summary: "3 pass 3 skip 0 fail",
    },
    {
      title: "src/a.ts runs a, c, and the test that spawns",
      append: { "src/a.ts": "globalThis.changed = 1\n" },
      summary: "3 pass 3 skip 0 fail",
    },
    {
      title: "a file with a generic arrow function runs a and the test that spawns",
      append: { "src/identity.ts": "globalThis.changed = 1\n" },
      summary: "2 pass 4 skip 0 fail",
    },
    {
      title: "a new test runs itself and the test that spawns",
      write: { "test/d.test.ts": "import { test } from 'bun:test'\ntest('d', () => {})\n" },
      summary: "2 pass 5 skip 0 fail",
    },
    {
      title: "a change inside add runs its callers, later tests, and the test that spawned",
      write: { "src/math.ts": MATH.replace("left + right", "right + left") },
      summary: "3 pass 3 skip 0 fail",
    },
    {
      title: "a change inside multiply runs its caller and the test that spawned",
      write: { "src/math.ts": MATH.replace("left * right", "right * left") },
      summary: "2 pass 4 skip 0 fail",
    },
    {
      title: "a change outside functions runs every test that loaded the file",
      append: { "src/math.ts": "export const scale = 1\n" },
      summary: "3 pass 3 skip 0 fail",
    },
  ])("$title", ({ write = {}, append = {}, summary }) => {
    expect(changeAndSelect({ write, append }).summary).toBe(summary);
  });

  test("all checks that a failed test would have been selected", () => {
    workspace.write({ files: { "src/a.ts": "export const a = () => 2\n" } });
    const result = run({ mode: "all" });
    restore();
    expect(result.summary).toBe("5 pass 1 fail");
    expect(burstciLine({ ...result, label: "check" }).line).toContain(
      "1 test file failed, all would have been selected",
    );
  });

  test("a bunfig change runs everything", () => {
    expect(changeAndSelect({ append: { "bunfig.toml": "# y\n" } }).summary).toBe("6 pass 0 fail");
  });

  test("--isolate without a record keeps one plan for every test file", () => {
    workspace.remove({ file: ".burstci" });
    const result = run({ mode: "select", isolate: true });
    expect(result.summary).toBe("6 pass 0 fail");
    expect(result.output.match(/^burstci: .*running/gm)?.length).toBe(1);
  });

  test("--isolate counts only the calls of each test file", () => {
    workspace.write({ files: { "src/math.ts": MATH.replace("left + right", "right + left") } });
    const result = run({ mode: "select", isolate: true });
    restore();
    expect(result.summary).toBe("2 pass 4 skip 0 fail");
  });
});
