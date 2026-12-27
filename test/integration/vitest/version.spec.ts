import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace } from "../../helpers/workspace";
import { prepareVitestFixture } from "./helpers/fixture";
import { runVitest } from "./helpers/session";

const ALL_TESTS = ["test/a.test.ts", "test/b.test.ts", "test/c.test.ts"];

describe("vitest 3.0.9, older than 3.1.0", () => {
  const workspace = createWorkspace({ name: "vitest-unsupported", node: "current" });

  beforeAll(() => {
    prepareVitestFixture({ workspace, version: "3.0.9" });
    workspace.succeed({
      command: "npm",
      args: ["install", "--save-dev", "--legacy-peer-deps", "vitest@3.0.9"],
    });
    workspace.commit();
  });

  test("says the version is not supported and runs every test without recording", () => {
    const { output, tests } = runVitest({ workspace, mode: "all" });
    expect(output).toContain("this Vitest version is not supported");
    expect(tests).toEqual(ALL_TESTS);
    expect(fs.existsSync(path.join(workspace.directory, ".burstci"))).toBe(false);
  });

  test("runs every test in select mode", () => {
    workspace.append({ file: "src/a.ts", content: "globalThis.changed = 1\n" });
    expect(runVitest({ workspace, mode: "select" }).tests).toEqual(ALL_TESTS);
  });
});
