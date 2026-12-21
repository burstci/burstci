import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace } from "../../helpers/workspace";
import { prepareVitestFixture } from "./helpers/fixture";
import { runVitest, VITEST_VERSIONS } from "./helpers/session";

const REGISTER = `const fs = require('node:fs')
require.extensions['.page'] = (module, filename) => module._compile(fs.readFileSync(filename, 'utf8'), filename)
`;

const PAGE = `const fs = require('node:fs')
const path = require('node:path')
process.stdout.write(fs.readFileSync(path.join(__dirname, 'page.txt'), 'utf8').trim())
`;

const PAGE_TEST = `import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
const file = (name: string) => fileURLToPath(new URL(name, import.meta.url))
test('page', () => {
  const output = execFileSync(process.execPath, ['--require', file('../src/page/register.js'), file('../src/page/server.page')], { encoding: 'utf8' })
  expect(output).toBe('page')
})
`;

const LATE_TEST = `import { execFileSync } from 'node:child_process'
import { expect, test } from 'vitest'
test('late', () => {
  const output = execFileSync(process.execPath, ['--no-experimental-require-module', '-e', 'process.stdout.write("late")'], { encoding: 'utf8' })
  expect(output).toBe('late')
})
`;

describe.each(VITEST_VERSIONS)("vitest $version require extensions", ({ version, node }) => {
  const workspace = createWorkspace({ name: `vitest-require-extensions-${version}`, node });

  beforeAll(() => {
    prepareVitestFixture({ workspace, version });
    workspace.write({
      files: {
        "src/page/package.json": '{ "type": "commonjs" }\n',
        "src/page/register.js": REGISTER,
        "src/page/server.page": PAGE,
        "src/page/page.txt": "page\n",
        "test/page.test.ts": PAGE_TEST,
        "test/late.test.ts": LATE_TEST,
      },
    });
    workspace.commit();
  });

  test("a child process that loads its entry through require extensions runs and is recorded", () => {
    const recorded = runVitest({ workspace, mode: "all" });
    workspace.write({ files: { "src/page/page.txt": "page\n\n" } });
    const { output, tests } = runVitest({ workspace, mode: "select" });
    expect(recorded.output).not.toContain("FAIL");
    expect(recorded.output).not.toContain("ExperimentalWarning");
    expect(recorded.output).not.toMatch(/burstci: .* failed/);
    expect(output).not.toContain("FAIL");
    expect(tests).toEqual(["test/late.test.ts", "test/page.test.ts"]);
  });

  test("a child process that cannot require the recorder runs again after any change", () => {
    runVitest({ workspace, mode: "all" });
    workspace.write({ files: { "src/a.ts": "export const a = () => 1 + 0\n" } });
    const { tests } = runVitest({ workspace, mode: "select" });
    expect(tests).toEqual(["test/a.test.ts", "test/late.test.ts"]);
  });
});
