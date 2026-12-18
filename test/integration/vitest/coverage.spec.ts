import fs from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci } from "../../helpers/workspace";
import { ranVitestTests } from "./helpers/session";

const VERSION = "5.1.2";
const RECORDS = ".burstci/records/_root";
const CONFIG = ({ options }: { options: string }) => `import { defineConfig } from 'vitest/config'
import burstci from '@burstci/vitest'
export default defineConfig({
  plugins: [burstci({ mode: process.env.FIXTURE_MODE${options} })],
  test: { coverage: { provider: 'v8', include: ['src/**'], thresholds: { 100: true } } },
})
`;
const COUNTER = "export const count = (value: number) => value + 1\n";

describe(`vitest ${VERSION} coverage`, () => {
  const workspace = createWorkspace({ name: "vitest-coverage", node: "current" });
  const coverageRun = ({ mode }: { mode: "all" | "select" }) => {
    const { output, status } = workspace.run({
      command: "npx",
      args: ["vitest", "run", "--reporter=verbose", "--coverage"],
      environment: { FIXTURE_MODE: mode },
    });
    return { output, status, ...ranVitestTests({ output }) };
  };
  const restore = () => {
    workspace.git({ args: ["checkout", "-q", "--", "."] });
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        "src/math.ts":
          "export const add = (left: number, right: number) => left + right\nexport const multiply = (left: number, right: number) => left * right\n",
        "src/counter.ts": COUNTER,
        "test/add.test.ts":
          "import { test, expect } from 'vitest'\nimport { add } from '../src/math'\ntest('add', () => expect(add(1, 2)).toBe(3))\n",
        "test/multiply.test.ts":
          "import { test, expect } from 'vitest'\nimport { multiply } from '../src/math'\ntest('multiply', () => expect(multiply(2, 3)).toBe(6))\n",
        "test/counter.test.ts":
          "import { test, expect } from 'vitest'\nimport { count } from '../src/counter'\ntest('count', () => expect(count(1)).toBe(2))\n",
        "vitest.config.ts": CONFIG({ options: "" }),
        ".gitignore": "node_modules/\n.burstci/\ncoverage/\n",
      },
    });
    workspace.succeed({
      command: "npm",
      args: ["install", "--save-dev", `vitest@${VERSION}`, `@vitest/coverage-v8@${VERSION}`],
    });
    installBurstci({ workspace, packages: ["core", "vitest"] });
    workspace.commit();
    expect(coverageRun({ mode: "all" }).status).toBe(0);
  });

  test("a narrowed run checks the coverage of the changed files only", () => {
    workspace.write({ files: { "src/counter.ts": COUNTER.replace("value + 1", "1 + value") } });
    const result = coverageRun({ mode: "select" });
    restore();
    expect(result.tests).toEqual(["test/counter.test.ts"]);
    expect(result.output).not.toContain("math.ts");
    expect(result.status).toBe(0);
  });

  test("a change to a file runs every test that loaded it, so the whole file is covered", () => {
    workspace.write({
      files: {
        "src/math.ts":
          "export const add = (left: number, right: number) => right + left\nexport const multiply = (left: number, right: number) => left * right\n",
      },
    });
    const result = coverageRun({ mode: "select" });
    restore();
    expect(result.tests).toEqual(["test/add.test.ts", "test/multiply.test.ts"]);
    expect(result.status).toBe(0);
  });

  test("an uncovered line in a changed file fails the threshold", () => {
    workspace.write({
      files: { "src/counter.ts": `${COUNTER}export const reset = () => 0\n` },
    });
    const result = coverageRun({ mode: "select" });
    restore();
    expect(result.output).toContain("does not meet");
    expect(result.status).not.toBe(0);
  });

  test("record: false runs everything without writing a record", () => {
    workspace.write({ files: { "vitest.config.ts": CONFIG({ options: ", record: false" }) } });
    workspace.git({ args: ["commit", "-qam", "no record"] });
    const recordsBefore = fs.readdirSync(workspace.inside({ file: RECORDS }).filePath);
    const result = coverageRun({ mode: "all" });
    expect(result.tests).toEqual([
      "test/add.test.ts",
      "test/counter.test.ts",
      "test/multiply.test.ts",
    ]);
    expect(fs.readdirSync(workspace.inside({ file: RECORDS }).filePath)).toEqual(recordsBefore);
  });

  test("the mode written in the config is used, whatever the environment says", () => {
    workspace.write({
      files: {
        "vitest.config.ts": CONFIG({ options: "" }).replace(
          "mode: process.env.FIXTURE_MODE",
          'mode: "select"',
        ),
      },
    });
    workspace.git({ args: ["commit", "-qam", "select in the config"] });
    expect(coverageRun({ mode: "all" }).status).toBe(0);
    workspace.write({ files: { "src/counter.ts": COUNTER.replace("value + 1", "1 + value") } });
    const { output, status } = workspace.run({
      command: "npx",
      args: ["vitest", "run", "--reporter=verbose", "--coverage"],
      environment: { CI: "true", BURSTCI_MODE: "all" },
    });
    restore();
    expect(ranVitestTests({ output }).tests).toEqual(["test/counter.test.ts"]);
    expect(status).toBe(0);
  });
});
