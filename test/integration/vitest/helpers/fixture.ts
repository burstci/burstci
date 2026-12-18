import { installBurstci, type Workspace } from "../../../helpers/workspace";

export const prepareVitestFixture = ({
  workspace,
  version,
}: {
  workspace: Workspace;
  version: string;
}) => {
  workspace.reset();
  workspace.write({
    files: {
      "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
      "src/a.ts": "export const a = () => 1\n",
      "src/b.ts": `import fs from 'node:fs'
export const b = () => fs.readFileSync(new URL('./data.json', import.meta.url), 'utf8').length
`,
      "src/data.json": '{"x":1}\n',
      "src/setup.json": '{"y":1}\n',
      "test/a.test.ts": `import { test, expect } from 'vitest'
import { a } from '../src/a'
test('a', () => expect(a()).toBe(process.env.FAIL_A ? 0 : 1))
`,
      "test/b.test.ts": `import { test, expect } from 'vitest'
import { b } from '../src/b'
test('b', () => expect(b()).toBeGreaterThan(0))
`,
      "test/c.test.ts": `import { test, expect } from 'vitest'
test('c', async () => { const { b } = await import('../src/b'); expect(b()).toBeGreaterThan(0) })
`,
      "test/setup.ts": `import fs from 'node:fs'
fs.readFileSync(new URL('../src/setup.json', import.meta.url), 'utf8')
`,
      "vitest.config.ts": `import { defineConfig } from 'vitest/config'
import burstci from '@burstci/vitest'
export default defineConfig({ plugins: [burstci({ mode: process.env.FIXTURE_MODE })], test: { setupFiles: ['test/setup.ts'] } })
`,
      ".github/workflows/ci.yml": "on: push\njobs: {}\n",
      ".gitignore": "node_modules/\n.burstci/\n",
    },
  });
  workspace.succeed({
    command: "npm",
    args: ["install", "--save-dev", "--legacy-peer-deps", `vitest@${version}`],
  });
  installBurstci({ workspace, packages: ["core", "vitest"] });
  workspace.commit();
};
