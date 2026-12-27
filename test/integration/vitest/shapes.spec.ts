import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci } from "../../helpers/workspace";
import { runVitest } from "./helpers/session";
import { LIST, SHAPES, SUM } from "./helpers/shapes-fixture";

const VITEST = "import { test, expect } from 'vitest'\n";

const CONFIG = `import { defineConfig } from 'vitest/config'
import burstci from '@burstci/vitest'
export default defineConfig({ plugins: [burstci({ mode: process.env.FIXTURE_MODE })] })
`;

const testOf = ({ file }: { file: string }) => `test/${file.replace(/\..*$/, "")}.test.ts`;

const loading = ({ file, use }: { file: string; use: string }) =>
  `${VITEST}import { ${use} } from '../src/${file.replace(/\..*$/, "")}'\ntest('loads', () => { expect(${use}).toBeDefined() })\n`;

const EDITS = Object.entries(SHAPES).flatMap(([file, { source, edits }]) =>
  edits.map(({ title, from, to }) => ({ title, file, source, from, to })),
);

const workspace = createWorkspace({ name: "vitest-shapes", node: "current" });

describe("vitest 5.1.2 code outside functions", () => {
  const selectAfter = ({
    file,
    source,
    from,
    to,
  }: {
    file: string;
    source: string;
    from: string;
    to: string;
  }) => {
    expect(source).toContain(from);
    workspace.write({ files: { [`src/${file}`]: source.replace(from, to) } });
    const { tests } = runVitest({ workspace, mode: "select" });
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    return tests;
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        "tsconfig.json": '{ "compilerOptions": { "experimentalDecorators": true } }\n',
        "vitest.config.ts": CONFIG,
        ".gitignore": "node_modules/\n.burstci/\n",
        "src/setup.ts": "export const config = 1\nexport type Setup = number\n",
        "src/list.tsx": LIST,
        "src/sum.js": SUM,
        ...Object.fromEntries(
          Object.entries(SHAPES).flatMap(([file, { source, use }]) => [
            [`src/${file}`, source],
            [testOf({ file }), loading({ file, use })],
          ]),
        ),
        "test/list.test.ts": `${VITEST}import { list } from '../src/list'\ntest('list', () => { expect(list()).toHaveLength(2) })\n`,
        "test/plain.test.ts": `${VITEST}import { plain } from '../src/list'\ntest('plain', () => { expect(plain()).toBe(1) })\n`,
        "test/shown.test.ts": `${VITEST}import { sum } from '../src/sum'\ntest('shown', () => { expect(sum.toString()).toContain('a + b') })\n`,
        "test/summed.test.ts": `${VITEST}import { sum } from '../src/sum'\ntest('summed', () => { expect(sum(1, 1)).toBe(2) })\n`,
      },
    });
    workspace.succeed({
      command: "npm",
      args: ["install", "--save-dev", "--legacy-peer-deps", "vitest@5.1.2"],
    });
    installBurstci({ workspace, packages: ["core", "vitest"] });
    workspace.commit();
    const { output } = runVitest({ workspace, mode: "all" });
    expect(output).toContain(`${Object.keys(SHAPES).length + 4} passed`);
    expect(output).not.toContain("recording problem");
  });

  test.each(EDITS)("$title runs the tests that load the file", ({ file, source, from, to }) => {
    expect(selectAfter({ file, source, from, to })).toEqual([testOf({ file })]);
  });

  test("a fragment constant runs the tests that rendered a fragment", () => {
    expect(selectAfter({ file: "list.tsx", source: LIST, from: "'group'", to: "'other'" })).toEqual(
      ["test/list.test.ts"],
    );
  });

  test("a comment in a function runs the tests that read its source text", () => {
    expect(
      selectAfter({ file: "sum.js", source: SUM, from: "{ return", to: "{ /* adds */ return" }),
    ).toEqual(["test/shown.test.ts"]);
  });
});
