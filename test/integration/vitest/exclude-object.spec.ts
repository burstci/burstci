import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace } from "../../helpers/workspace";
import { prepareVitestFixture } from "./helpers/fixture";
import { runVitest, VITEST_VERSIONS } from "./helpers/session";

const SPREAD_EXCLUDE = `import { defineConfig, defaultExclude } from 'vitest/config'
import burstci from '@burstci/vitest'
export default defineConfig({
  plugins: [burstci({ mode: process.env.FIXTURE_MODE })],
  test: { setupFiles: ['test/setup.ts'], exclude: { ...defaultExclude, extra: process.env.EXTRA_EXCLUDE && 'e2e/**' } },
})
`;

describe.each(VITEST_VERSIONS)(
  "vitest $version exclude written as an object",
  ({ version, node }) => {
    const workspace = createWorkspace({ name: `vitest-exclude-object-${version}`, node });

    beforeAll(() => {
      prepareVitestFixture({ workspace, version });
      workspace.write({ files: { "vitest.config.ts": SPREAD_EXCLUDE } });
      workspace.commit();
    });

    test("records with the patterns of the object", () => {
      const { output } = runVitest({ workspace, mode: "all" });
      expect(output).toContain("recorded dependencies of 3 test files");
    });

    test("selects only the tests related to the change", () => {
      workspace.write({ files: { "src/a.ts": "export const a = () => 2 - 1\n" } });
      const { output, tests } = runVitest({ workspace, mode: "select" });
      workspace.git({ args: ["checkout", "-q", "--", "."] });
      expect(output).toContain("running 1 of 3 test files");
      expect(tests).toEqual(["test/a.test.ts"]);
    });
  },
);
