import { beforeAll, describe, expect, test } from "vitest";
import { burstciLine, createWorkspace } from "../../helpers/workspace";
import { prepareVitestFixture } from "./helpers/fixture";
import { runVitest, VITEST_VERSIONS } from "./helpers/session";

describe.each(VITEST_VERSIONS)("vitest $version miss check", ({ version, node }) => {
  const workspace = createWorkspace({ name: `vitest-miss-check-${version}`, node });
  const run = (options: { mode: "all" | "select"; environment?: Record<string, string> }) =>
    runVitest({ workspace, ...options });
  const check = ({ output }: { output: string }) => burstciLine({ output, label: "check" });
  const restore = () => {
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    workspace.git({ args: ["clean", "-qfd", "-e", "node_modules", "-e", ".burstci"] });
  };

  beforeAll(() => {
    prepareVitestFixture({ workspace, version });
  });

  test("the first record has nothing to check against", () => {
    expect(check(run({ mode: "all" })).line).toContain(
      "skipped (no earlier record to compare with)",
    );
  });

  test("all checks that a failed test would have been selected", () => {
    workspace.write({ files: { "src/a.ts": "export const a = () => 2\n" } });
    const result = run({ mode: "all" });
    restore();
    run({ mode: "all" });
    expect(check(result).line).toContain("1 test file failed, all would have been selected");
  });

  test("all reports a failed test that select would have missed", () => {
    const result = run({ mode: "all", environment: { FAIL_A: "1" } });
    expect(check(result).line).toContain(
      "1 of 1 test file that failed would have been missed: test/a.test.ts",
    );
    expect(burstciLine({ ...result, label: "check totals" }).line).toContain(
      "2 with failures, 1 test file missed",
    );
  });

  test("all skips the check when select would have run everything", () => {
    workspace.append({ file: "vitest.config.ts", content: "// y\n" });
    const result = run({ mode: "all", environment: { FAIL_A: "1" } });
    restore();
    expect(check(result).line).toContain(
      "skipped (select would have run all tests: config:vitest.config.ts)",
    );
  });
});
