import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci } from "../../helpers/workspace";
import { SUMMARY_LINE } from "./helpers/summary";

describe("bun reads and failures", () => {
  const workspace = createWorkspace({ name: "bun-reads", node: "current" });
  const run = ({ mode, failure = "" }: { mode: "all" | "select"; failure?: string }) => {
    const { output } = workspace.run({
      command: "bun",
      args: ["test"],
      environment: { FIXTURE_MODE: mode, FIXTURE_FAILURE: failure },
    });
    return [...output.matchAll(SUMMARY_LINE)].map((match) => match[1]).join(" ");
  };
  const changeAndSelect = ({ write }: { write: Record<string, string> }) => {
    workspace.write({ files: write });
    const summary = run({ mode: "select" });
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    return summary;
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        "burstci.ts":
          'import burstci from "@burstci/bun";\nawait burstci({ mode: process.env.FIXTURE_MODE });\n',
        "bunfig.toml": '[test]\npreload = ["./burstci.ts"]\n',
        ".gitignore": "node_modules/\n.burstci/\ndist/\n",
        "dist/built.txt": "built\n",
        "src/built.ts": "export const built = 1\n",
        "test/built.test.ts":
          "import { test, expect } from 'bun:test'\nimport fs from 'node:fs'\ntest('built', () => expect(fs.readFileSync('dist/built.txt', 'utf8')).toBe('built\\n'))\n",
        "src/fixture.json": '{"x":1}\n',
        "src/helper.ts":
          "import fs from 'node:fs'\nexport const data = JSON.parse(fs.readFileSync(import.meta.dir + '/fixture.json', 'utf8'))\n",
        "test/helper-1.test.ts":
          "import { test, expect } from 'bun:test'\nimport { data } from '../src/helper'\ntest('first', () => expect(data.x).toBe(1))\n",
        "test/helper-2.test.ts":
          "import { test, expect } from 'bun:test'\nimport { data } from '../src/helper'\ntest('second', () => expect(data.x).toBe(1))\n",
        "src/file.json": '{"y":1}\n',
        "src/promise.json": '{"z":1}\n',
        "test/async.test.ts":
          "import { test, expect } from 'bun:test'\nimport fs from 'node:fs'\ntest('async', async () => {\n  const parsed = await Bun.file(import.meta.dir + '/../src/file.json').json()\n  const text = await fs.promises.readFile(import.meta.dir + '/../src/promise.json', 'utf8')\n  expect(parsed.y + JSON.parse(text).z).toBe(2)\n})\n",
        "test/each.test.ts":
          "import { beforeAll, test, expect } from 'bun:test'\nbeforeAll(() => { if (process.env.FIXTURE_FAILURE === 'hook') throw new Error('hook') })\ntest.each([[1]])('row %d', (value) => expect(value).toBe(process.env.FIXTURE_FAILURE === 'each' ? 2 : 1))\n",
        "src/underscore.ts": "export const underscore = () => 1\n",
        "test/underscore_test.ts":
          "import { test, expect } from 'bun:test'\nimport { underscore } from '../src/underscore'\ntest('underscore', () => expect(underscore()).toBe(1))\n",
      },
    });
    installBurstci({ workspace, packages: ["core", "bun"] });
    workspace.commit();
    expect(run({ mode: "all" })).toBe("6 pass 0 fail");
  });

  test.each<{ title: string; write: Record<string, string>; summary: string }>([
    {
      title: "a file read while a shared module loads runs every test that imports it",
      write: { "src/fixture.json": '{"x":1 }\n' },
      summary: "3 pass 3 skip 0 fail",
    },
    {
      title: "a file read through Bun.file runs its test",
      write: { "src/file.json": '{"y":1 }\n' },
      summary: "2 pass 4 skip 0 fail",
    },
    {
      title: "a file read through fs.promises runs its test",
      write: { "src/promise.json": '{"z":1 }\n' },
      summary: "2 pass 4 skip 0 fail",
    },
    {
      title: "a test file named with _test runs on its own changes",
      write: { "src/underscore.ts": "export const underscore = () => 1 + 0\n" },
      summary: "2 pass 4 skip 0 fail",
    },
    {
      title: "a change in the root package runs the test reading its ignored build output",
      write: { "src/built.ts": "export const built = 2\n" },
      summary: "1 pass 5 skip 0 fail",
    },
  ])("$title", ({ write, summary }) => {
    expect(changeAndSelect({ write })).toBe(summary);
  });

  test.each([
    { title: "a failure in test.each", failure: "each" },
    { title: "a failure in beforeAll", failure: "hook" },
  ])("$title runs the test file again on the next select", ({ failure }) => {
    const failed = run({ mode: "all", failure });
    const selected = run({ mode: "select" });
    run({ mode: "all" });
    expect(failed).toContain("1 fail");
    expect(selected).toBe("1 pass 5 skip 0 fail");
  });
});
