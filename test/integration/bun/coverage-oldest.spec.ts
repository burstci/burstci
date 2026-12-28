import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci } from "../../helpers/workspace";
import { SUMMARY_LINE } from "./helpers/summary";

const OLDEST_BUN = "1.2.22";

const testOf = ({ name }: { name: string }) =>
  `import { test, expect } from 'bun:test'\nimport { ${name} } from '../src/${name}'\ntest('${name}', () => expect(${name}(2)).toBe(4))\n`;

describe(`bun ${OLDEST_BUN} coverage`, () => {
  const workspace = createWorkspace({ name: "bun-coverage-oldest", node: "current" });
  const run = ({ mode, coverage }: { mode: "all" | "select"; coverage: boolean }) => {
    const { output, status } = workspace.run({
      command: "npx",
      args: ["bun", "test", ...(coverage ? ["--coverage"] : [])],
      environment: { FIXTURE_MODE: mode },
    });
    return {
      status,
      summary: [...output.matchAll(SUMMARY_LINE)].map((match) => match[1]).join(" "),
    };
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        "src/twice.ts": "export const twice = (value: number) => value * 2\n",
        "src/square.ts": "export const square = (value: number) => value * value\n",
        "test/twice.test.ts": testOf({ name: "twice" }),
        "test/square.test.ts": testOf({ name: "square" }),
        "burstci.ts":
          'import burstci from "@burstci/bun";\nawait burstci({ mode: process.env.FIXTURE_MODE });\n',
        "bunfig.toml": '[test]\npreload = ["./burstci.ts"]\ncoverageThreshold = 1.0\n',
        ".gitignore": "node_modules/\n.burstci/\n",
      },
    });
    workspace.succeed({ command: "npm", args: ["install", "--save-dev", `bun@${OLDEST_BUN}`] });
    installBurstci({ workspace, packages: ["core", "bun"] });
    workspace.commit();
  });

  test("a run with coverage records every test", () => {
    expect(run({ mode: "all", coverage: true })).toEqual({
      status: 0,
      summary: "2 pass 0 fail",
    });
  });

  test("a change runs every test with coverage and the related ones without it", () => {
    workspace.write({
      files: { "src/twice.ts": "export const twice = (value: number) => 2 * value\n" },
    });
    expect(run({ mode: "select", coverage: false }).summary).toBe("1 pass 1 skip 0 fail");
    expect(run({ mode: "select", coverage: true })).toEqual({
      status: 0,
      summary: "2 pass 0 fail",
    });
  });
});
