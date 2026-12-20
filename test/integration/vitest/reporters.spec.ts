import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace } from "../../helpers/workspace";
import { prepareVitestFixture } from "./helpers/fixture";
import { VITEST_VERSIONS } from "./helpers/session";

const EMPTY_REPORTERS = `import { defineConfig } from 'vitest/config'
import burstci from '@burstci/vitest'
export default defineConfig({ plugins: [burstci({ mode: process.env.FIXTURE_MODE })], test: { reporters: [] } })
`;

describe.each(VITEST_VERSIONS)("vitest $version reporters", ({ version, node }) => {
  const workspace = createWorkspace({ name: `vitest-reporters-${version}`, node });
  const runWithoutReporterOption = ({
    args = [],
    environment = {},
  }: {
    args?: string[];
    environment?: Record<string, string>;
  }) =>
    workspace.run({
      command: "npx",
      args: ["vitest", "run", ...args],
      environment: { FIXTURE_MODE: "all", ...environment },
    });

  beforeAll(() => {
    prepareVitestFixture({ workspace, version });
    workspace.write({ files: { "vitest.empty-reporters.config.ts": EMPTY_REPORTERS } });
    workspace.commit();
  });

  test("on GitHub Actions a failed test keeps its annotation", () => {
    const { output } = runWithoutReporterOption({
      environment: { GITHUB_ACTIONS: "true", FAIL_A: "1" },
    });
    expect(output).toContain("::error file=");
    expect(output).toContain("recorded dependencies of 3 test files");
  });

  test("an empty reporters list still prints the results", () => {
    const { output } = runWithoutReporterOption({
      args: ["--config", "vitest.empty-reporters.config.ts"],
    });
    expect(output).toContain("3 passed");
    expect(output).toContain("recorded dependencies of 3 test files");
  });
});
