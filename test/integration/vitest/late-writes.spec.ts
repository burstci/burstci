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

const REMOVING_TEST = `import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { test } from 'vitest'
test('removing', () => {
  fs.rmSync(String(process.env.BURSTCI_RECORDING_DIRECTORY), { recursive: true, force: true })
  const script = "require('node:fs').readFileSync('src/data.json')"
  spawnSync(process.execPath, ['-e', script], { stdio: 'inherit' })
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

describe("vitest 3.1.0 with a test that removes the recording directory", () => {
  const workspace = createWorkspace({ name: "vitest-removed-recording", node: "oldest" });

  beforeAll(() => {
    prepareVitestFixture({ workspace, version: "3.1.0" });
    workspace.write({ files: { "test/removing.test.ts": REMOVING_TEST } });
    workspace.commit();
  });

  test("reports the failure instead of saving a partial record", () => {
    const { output } = runVitest({ workspace, mode: "all" });
    expect(output).toContain("saving the record failed");
    expect(output).not.toContain("recorded dependencies");
  });
});
