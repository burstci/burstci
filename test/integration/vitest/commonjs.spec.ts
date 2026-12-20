import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace } from "../../helpers/workspace";
import { prepareVitestFixture } from "./helpers/fixture";
import { runVitest } from "./helpers/session";

const REQUIRING_CONFIG = `const { defineConfig } = require('vitest/config')
const burstci = require('@burstci/vitest')
module.exports = defineConfig({ plugins: [burstci({ mode: process.env.FIXTURE_MODE })], test: { setupFiles: ['test/setup.ts'] } })
`;

const TYPED_IMPORT = `import burstci from '@burstci/vitest'
import burstciRequired = require('@burstci/vitest')
export const plugins = [burstci({ mode: 'all' }), burstciRequired({ mode: 'all' }), burstciRequired.default({ mode: 'all' })]
`;

describe("vitest 3.1.0 on vite 5 in a CommonJS package", () => {
  const workspace = createWorkspace({ name: "vitest-commonjs-3.1.0", node: "oldest" });

  beforeAll(() => {
    prepareVitestFixture({ workspace, version: "3.1.0" });
    workspace.succeed({
      command: "npm",
      args: ["install", "--save-dev", "--legacy-peer-deps", "vite@5.4.21"],
    });
    workspace.succeed({ command: "npm", args: ["pkg", "delete", "type"] });
    workspace.commit();
  });

  test("a TypeScript config bundled to CommonJS loads the plugin and records", () => {
    const { output } = runVitest({ workspace, mode: "all" });
    expect(output).toContain("recorded dependencies of 3 test files");
  });

  test("the next run selects from that record", () => {
    workspace.write({ files: { "src/a.ts": "export const a = () => 2 - 1\n" } });
    const { output, tests } = runVitest({ workspace, mode: "select" });
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    expect(output).toContain("running 1 of 3 test files");
    expect(tests).toEqual(["test/a.test.ts"]);
  });

  test("a CommonJS config gets the plugin from a plain require", () => {
    workspace.remove({ file: "vitest.config.ts" });
    workspace.write({ files: { "vitest.config.cjs": REQUIRING_CONFIG } });
    const { output } = runVitest({ workspace, mode: "all" });
    workspace.remove({ file: "vitest.config.cjs" });
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    expect(output).toContain("recorded dependencies of 3 test files");
  });

  test("TypeScript types the plugin in a CommonJS package", () => {
    workspace.write({ files: { "typed-import.cts": TYPED_IMPORT } });
    workspace.succeed({
      command: "npm",
      args: [
        "install",
        "--save-dev",
        "--legacy-peer-deps",
        "typescript@5.9.3",
        "@types/node@22.20.7",
      ],
    });
    const { output, status } = workspace.run({
      command: "npx",
      args: ["tsc", "--noEmit", "--strict", "--module", "node16", "typed-import.cts"],
    });
    workspace.remove({ file: "typed-import.cts" });
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    expect(output).toBe("");
    expect(status).toBe(0);
  });
});
