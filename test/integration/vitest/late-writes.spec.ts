import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace } from "../../helpers/workspace";
import { prepareVitestFixture } from "./helpers/fixture";
import { runVitest } from "./helpers/session";

const LATE_CHILD = `import { spawn } from 'node:child_process'
import { test } from 'vitest'
test('late', () => {
  const script = "setTimeout(() => require('node:fs').readFileSync('src/data.json'), 1500)"
  spawn(process.execPath, ['-e', script], { stdio: 'inherit' }).unref()
})
`;

describe("vitest 3.1.0 with a process that outlives the run", () => {
  const workspace = createWorkspace({ name: "vitest-late-writes", node: "oldest" });

  beforeAll(() => {
    prepareVitestFixture({ workspace, version: "3.1.0" });
    workspace.write({ files: { "test/late.test.ts": LATE_CHILD } });
    workspace.commit();
  });

  test("drops what it reads after the record is saved without reporting a failure", () => {
    const { output } = runVitest({ workspace, mode: "all" });
    expect(output).toContain("recorded dependencies of 4 test files");
    expect(output).not.toContain("failed:");
  });
});
