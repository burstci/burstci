import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci } from "../../helpers/workspace";
import { SUMMARY_LINE } from "./helpers/summary";

const IMPORTING_TEST = `import { test, expect } from 'bun:test'
import { label } from '../src/script'
test('label', () => expect(label()).toBe('label'))
`;

describe("bun hashbang sources", () => {
  const workspace = createWorkspace({ name: "bun-hashbang", node: "current" });
  const run = ({ mode }: { mode: "all" | "select" }) => {
    const { output } = workspace.run({
      command: "bun",
      args: ["test"],
      environment: { FIXTURE_MODE: mode },
    });
    return {
      output,
      summary: [...output.matchAll(SUMMARY_LINE)].map((match) => match[1]).join(" "),
    };
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        "burstci.ts":
          'import burstci from "@burstci/bun";\nawait burstci({ mode: process.env.FIXTURE_MODE });\n',
        "bunfig.toml": '[test]\npreload = ["./burstci.ts"]\n',
        ".gitignore": "node_modules/\n.burstci/\n",
        "src/script.ts":
          "#!/usr/bin/env bun\nimport { prefix } from './shared'\nexport const label = () => prefix + 'label'\n",
        "src/shared.ts": "export const prefix = ''\n",
        "src/other.ts": "export const other = () => 1\n",
        "test/first.test.ts": IMPORTING_TEST,
        "test/second.test.ts": IMPORTING_TEST,
        "test/other.test.ts":
          "import { test, expect } from 'bun:test'\nimport { other } from '../src/other'\ntest('other', () => expect(other()).toBe(1))\n",
      },
    });
    installBurstci({ workspace, packages: ["core", "bun"] });
    workspace.commit();
  });

  test("a module imported by a file starting with a hashbang runs every test importing it", () => {
    const recorded = run({ mode: "all" });
    workspace.write({ files: { "src/shared.ts": "export const prefix = 'changed '\n" } });
    const selected = run({ mode: "select" });
    expect(recorded.summary).toBe("3 pass 0 fail");
    expect(recorded.output).not.toContain("scanning the imports");
    expect(selected.summary).toBe("0 pass 1 skip 2 fail");
  });
});
