import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci } from "../../helpers/workspace";
import { SUMMARY_LINE } from "./helpers/summary";

const PRICES = {
  "src/prices.ts":
    "export const twice = (value: number) => value * 2\nexport const half = (value: number) => value / 2\n",
};

describe("bun records of part of a test file", () => {
  const workspace = createWorkspace({ name: "bun-partial-record", node: "current" });
  const run = ({ mode, args = [] }: { mode: "all" | "select"; args?: string[] }) => {
    const { output } = workspace.run({
      command: "bun",
      args: ["test", ...args],
      environment: { FIXTURE_MODE: mode },
    });
    return [...output.matchAll(SUMMARY_LINE)].map((match) => match[1]).join(" ");
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        ...PRICES,
        "test/prices.test.ts":
          "import { test, expect } from 'bun:test'\nimport { half, twice } from '../src/prices'\ntest('twice', () => expect(twice(2)).toBe(4))\ntest('half', () => expect(half(4)).toBe(2))\n",
        "burstci.ts":
          'import burstci from "@burstci/bun";\nawait burstci({ mode: process.env.FIXTURE_MODE });\n',
        "bunfig.toml": '[test]\npreload = ["./burstci.ts"]\n',
        ".gitignore": "node_modules/\n.burstci/\n",
      },
    });
    installBurstci({ workspace, packages: ["core", "bun"] });
    workspace.commit();
  });

  test.each([["-t", "twice"], ["-ttwice"], ["--test-name-pattern=twice"]])(
    "a change to a function that only a filtered-out test calls runs the file after %s",
    (...args) => {
      workspace.write({ files: PRICES });
      run({ mode: "all", args });
      workspace.write({
        files: { "src/prices.ts": PRICES["src/prices.ts"].replace("value / 2", "value * 0.5") },
      });
      expect(run({ mode: "select" })).toBe("2 pass 0 fail");
    },
  );
});
