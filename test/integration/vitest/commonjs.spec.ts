import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace } from "../../helpers/workspace";
import { prepareVitestFixture } from "./helpers/fixture";
import { runVitest } from "./helpers/session";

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
});
