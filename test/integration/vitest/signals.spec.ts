import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace } from "../../helpers/workspace";
import { prepareVitestFixture } from "./helpers/fixture";
import { runVitest, VITEST_VERSIONS } from "./helpers/session";

const LISTENER_TEST = `import { expect, test } from 'vitest'
test('signal listeners', () => {
  const handler = () => {}
  process.on('SIGTERM', handler)
  expect(process.listenerCount('SIGTERM', handler)).toBe(1)
  process.removeListener('SIGTERM', handler)
  expect(['SIGINT', 'SIGTERM'].map((signal) => process.listenerCount(signal))).toEqual([0, 0])
  expect(process.listeners('SIGTERM')).toEqual([])
  expect(process.rawListeners('SIGINT')).toEqual([])
  expect(process.eventNames()).not.toContain('SIGTERM')
})
`;

describe.each(VITEST_VERSIONS)("vitest $version signal listeners", ({ version, node }) => {
  const workspace = createWorkspace({ name: `vitest-signals-${version}`, node });

  beforeAll(() => {
    prepareVitestFixture({ workspace, version });
    workspace.write({ files: { "test/listeners.test.ts": LISTENER_TEST } });
    workspace.commit();
  });

  test("a test does not see the listeners the recorder adds", () => {
    const { output } = runVitest({ workspace, mode: "all" });
    expect(output).toContain("recorded dependencies of 4 test files");
    expect(output).not.toContain("FAIL");
  });
});
