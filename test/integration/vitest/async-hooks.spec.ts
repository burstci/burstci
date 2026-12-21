import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace } from "../../helpers/workspace";
import { prepareVitestFixture } from "./helpers/fixture";
import { runVitest, VITEST_VERSIONS } from "./helpers/session";

const HOOKS = `export async function resolve(specifier, context, nextResolve) {
  return nextResolve(specifier, context)
}
`;

const LOADER = `const { register } = require('node:module')
const { pathToFileURL } = require('node:url')
register('./hooks.mjs', pathToFileURL(__filename))
process.stdout.write(String(require('./value.mjs').value))
`;

const LOADER_TEST = `import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
test('loader', () => {
  const output = execFileSync(process.execPath, [fileURLToPath(new URL('../src/loader/start.cjs', import.meta.url))], { encoding: 'utf8' })
  expect(output).toBe('1')
})
`;

describe.each(VITEST_VERSIONS)("vitest $version asynchronous module hooks", ({ version, node }) => {
  const workspace = createWorkspace({ name: `vitest-async-hooks-${version}`, node });

  beforeAll(() => {
    prepareVitestFixture({ workspace, version });
    workspace.write({
      files: {
        "src/loader/hooks.mjs": HOOKS,
        "src/loader/start.cjs": LOADER,
        "src/loader/value.mjs": "export const value = 1\n",
        "test/loader.test.ts": LOADER_TEST,
      },
    });
    workspace.commit();
  });

  test("a child process that registers asynchronous hooks can require an ES module", () => {
    const recorded = runVitest({ workspace, mode: "all" });
    workspace.write({ files: { "src/loader/value.mjs": "export const value = 1 + 0\n" } });
    const { tests } = runVitest({ workspace, mode: "select" });
    expect(recorded.output).not.toContain("FAIL");
    expect(tests).toEqual(["test/loader.test.ts"]);
  });
});
