import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci } from "../../helpers/workspace";
import { SUMMARY_LINE } from "./helpers/summary";

const COUNTER = "export const count = (value: number) => value + 1\n";
const MATH = `import fs from "node:fs"
import { answer } from "answer-package"
import { count } from "./counter"
export const add = (left: number, right: number) => left + right
export const multiply = (left: number, right: number) => left * right
export const offset = () => count(fs.readFileSync(new URL("./data.json", import.meta.url), "utf8").length) - __dirname.length + import.meta.dir.length
export default function identity(value: number) { return value + answer - 42 }
`;
const TEXT = `import { count } from "./counter"
const __filename = "declared"
export { count, count as increment } from "./counter"
// import { missing } from "./missing"
export const label = () => \`\${count(0)} from "./counter" \${__filename}\`
`;
const TESTS = {
  "test/text.test.ts":
    "import { test, expect } from 'bun:test'\nimport { label } from '../src/text'\ntest('label', () => expect(label()).toBe('1 from \"./counter\" declared'))\n",
  "test/add.test.ts":
    "import { test, expect } from 'bun:test'\nimport identity, { add } from '../src/math'\nimport { first } from '../src/ignored'\ntest('add', () => expect(identity(add(1, 2)) + first()).toBe(4))\n",
  "test/multiply.test.ts":
    "import { test, expect } from 'bun:test'\nimport { multiply, offset } from '../src/math'\ntest('multiply', () => expect(multiply(2, 3) + offset()).toBe(15))\n",
  "test/counter.test.ts":
    "import { test, expect } from 'bun:test'\nimport { count } from '../src/counter'\ntest('count', () => expect(count(1)).toBe(2))\n",
};

describe("bun coverage", () => {
  const workspace = createWorkspace({ name: "bun-coverage", node: "current" });
  const run = ({ mode, coverage = true }: { mode: "all" | "select"; coverage?: boolean }) => {
    const { output, status } = workspace.run({
      command: "bun",
      args: ["test", "--isolate", ...(coverage ? ["--coverage"] : [])],
      environment: { FIXTURE_MODE: mode },
    });
    return {
      output,
      status,
      summary: [...output.matchAll(SUMMARY_LINE)].map((match) => match[1]).join(" "),
    };
  };
  const changeAndSelect = ({ files }: { files: Record<string, string> }) => {
    workspace.write({ files });
    const result = run({ mode: "select" });
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    return result;
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        "src/counter.ts": COUNTER,
        "src/math.ts": MATH,
        "src/text.ts": TEXT,
        "src/data.json": '{"x":1}\n',
        "src/ignored.ts": "export const first = () => 1\nexport const second = () => 2\n",
        ...TESTS,
        "burstci.ts":
          'import burstci from "@burstci/bun";\nawait burstci({ mode: process.env.FIXTURE_MODE });\n',
        "bunfig.toml":
          '[test]\npreload = ["./burstci.ts"]\ncoverageThreshold = 1.0\ncoverageSkipTestFiles = true\ncoveragePathIgnorePatterns = ["src/ignored.ts"]\n',
        ".gitignore": "node_modules/\n.burstci/\ncoverage/\n",
      },
    });
    installBurstci({ workspace, packages: ["core", "bun"] });
    workspace.write({
      files: {
        "src/node_modules/answer-package/package.json":
          '{ "name": "answer-package", "type": "module", "exports": "./index.js" }\n',
        "src/node_modules/answer-package/index.js": "export const answer = 42\n",
      },
    });
    workspace.commit();
    expect(run({ mode: "all" }).status).toBe(0);
  });

  test("a narrowed run checks the coverage of the changed files only", () => {
    const result = changeAndSelect({
      files: { "src/counter.ts": COUNTER.replace("value + 1", "1 + value") },
    });
    expect(result.summary).toBe("3 pass 1 skip 0 fail");
    expect(result.status).toBe(0);
  });

  test("a change to a file runs every test that called it, so the whole file is covered", () => {
    const result = changeAndSelect({
      files: { "src/math.ts": MATH.replace("left + right", "right + left") },
    });
    expect(result.summary).toBe("2 pass 2 skip 0 fail");
    expect(result.output).toMatch(/src\/math\.ts +\| +100\.00/);
    expect(result.status).toBe(0);
  });

  test("an uncovered function in a changed file fails the threshold", () => {
    const result = changeAndSelect({
      files: { "src/counter.ts": `${COUNTER}export const reset = () => 0\n` },
    });
    expect(result.status).not.toBe(0);
  });

  test("a deleted test that left unchanged functions uncalled fails against the record", () => {
    workspace.remove({ file: "test/add.test.ts" });
    const result = run({ mode: "select" });
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    expect(result.output).toMatch(
      /src\/math\.ts: functions 50\.00%, no longer called at line 4, 7/,
    );
    expect(result.status).not.toBe(0);
  });

  test("a test that reads the source text of a function still counts as run", () => {
    workspace.remove({ file: "test/add.test.ts" });
    const result = changeAndSelect({
      files: {
        "test/multiply.test.ts": TESTS["test/multiply.test.ts"].replace(
          "expect(multiply(2, 3)",
          "expect(String(multiply).length * 0 + multiply(2, 3)",
        ),
      },
    });
    expect(result.output).toContain("no longer called at line 4, 7");
    expect(result.status).not.toBe(0);
  });

  test("a changed test that still calls the unchanged functions passes", () => {
    const result = changeAndSelect({
      files: { "test/add.test.ts": TESTS["test/add.test.ts"].replace("1, 2", "2, 1") },
    });
    expect(result.summary).toBe("1 pass 3 skip 0 fail");
    expect(result.output).not.toContain("no longer called");
    expect(result.status).toBe(0);
  });

  test("a run without coverage loads every file as it is", () => {
    workspace.write({ files: { "src/counter.ts": COUNTER.replace("value + 1", "1 + value") } });
    const result = run({ mode: "select", coverage: false });
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    expect(result.summary).toBe("3 pass 1 skip 0 fail");
    expect(result.output).not.toContain("% Funcs");
  });
});
