import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace } from "../../helpers/workspace";
import { prepareVitestFixture } from "./helpers/fixture";
import { runVitest, VITEST_VERSIONS } from "./helpers/session";

const BROWSER_CONDITION = `import { defineConfig } from 'vitest/config'
import burstci from '@burstci/vitest'
export default defineConfig({
  plugins: [burstci({ mode: process.env.FIXTURE_MODE })],
  resolve: { conditions: ['browser'] },
  ssr: { resolve: { conditions: ['browser'] } },
  test: { setupFiles: ['test/setup.ts'] },
})
`;

describe.each(VITEST_VERSIONS)("vitest $version export conditions", ({ version, node }) => {
  const workspace = createWorkspace({ name: `vitest-conditions-${version}`, node });

  beforeAll(() => {
    prepareVitestFixture({ workspace, version });
    workspace.write({ files: { "vitest.config.ts": BROWSER_CONDITION } });
    workspace.commit();
  });

  test("the browser condition does not change how burstci loads its own parser", () => {
    const { output } = runVitest({ workspace, mode: "all" });
    expect(output).toContain("recorded dependencies of 3 test files");
  });
});
