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
  const directory = String(process.env.BURSTCI_RECORDING_DIRECTORY)
  fs.renameSync(directory, \`\${directory}-removed\`)
  const script = "require('node:fs').readFileSync('src/data.json')"
  spawnSync(process.execPath, ['-e', script], { stdio: 'inherit' })
})
`;

const BLOCKING_TEST = `import fs from 'node:fs'
import path from 'node:path'
import { threadId } from 'node:worker_threads'
import { test } from 'vitest'
test('blocking', async () => {
  const outputFile = path.join(String(process.env.BURSTCI_RECORDING_DIRECTORY), \`\${process.pid}-\${threadId}.jsonl\`)
  fs.rmSync(outputFile, { force: true })
  fs.mkdirSync(outputFile)
  fs.readFileSync('src/blocked.json')
  await new Promise((resolve) => setTimeout(resolve, 100))
  fs.rmSync(outputFile, { recursive: true })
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

describe("vitest 3.1.0 with a test that blocks its recording file", () => {
  const workspace = createWorkspace({ name: "vitest-blocked-recording", node: "oldest" });

  beforeAll(() => {
    prepareVitestFixture({ workspace, version: "3.1.0" });
    workspace.write({
      files: { "test/blocking.test.ts": BLOCKING_TEST, "src/blocked.json": "{}\n" },
    });
    workspace.commit();
  });

  test("reports the failed write", () => {
    const { output } = runVitest({ workspace, mode: "all" });
    expect(output).toContain("recording problem: writing the recording failed");
  });
});
