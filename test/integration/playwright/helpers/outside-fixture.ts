import { launchOptions } from "./session";

const STAGE = `export const seed = (): string => "seeded";
export const release = (): string => "released";
export const siteName = (): string => "shop";
export const open = (): number => 1;
export const close = (): number => 0;
`;

const stageTest = ({ name, body, from }: { name: string; body: string; from: string }) =>
  `import { execFileSync } from 'child_process';
import { expect } from '@playwright/test';
import { test } from '../lib/${from}';
import { close, open } from '../lib/stage';
test('${name} opens', ({}) => { expect(open()).toBe(1); });
${body}
`;

export const FILES = {
  "package.json": '{ "name": "fixture", "private": true }\n',
  ".gitignore": "node_modules/\n.burstci/\ntest-results/\n",
  "lib/stage.ts": STAGE,
  "lib/site.ts": "export const port = (): number => 80;\nexport const host = (): string => 'a';\n",
  "lib/plain.ts": "export { test } from '@playwright/test';\n",
  "lib/account.ts": `import { test as base } from '@playwright/test';
import { release } from './stage';
export const test = base.extend<{}, { account: string }>({
  account: [async ({}, use) => { await use('sam'); release(); }, { scope: 'worker' }],
});
`,
  "lib/global-setup.ts": `import { seed } from './stage';
export default () => { seed(); seed(); };
`,
  "tests/b-account.spec.ts": stageTest({
    name: "account",
    from: "account",
    body: "test('account', ({ account }) => { expect(account).toBe('sam'); });",
  }),
  "tests/c-close.spec.ts": stageTest({
    name: "close",
    from: "account",
    body: "test('closes', ({}) => { expect(close()).toBe(0); });",
  }),
  "tests/d-route.spec.ts": stageTest({
    name: "route",
    from: "plain",
    body: `test('route', async ({ page }) => {
  await page.route('**/*', (route) => route.fulfill({ body: String(execFileSync('sh', ['lib/read.sh'])) }));
  await page.goto('http://shop.test/');
  expect(await page.textContent('body')).toContain('stage');
});`,
  }),
  "tests/a-site.spec.ts": `import { expect, test } from '@playwright/test';
import { host, port } from '../lib/site';
test('site', () => { expect([host, port]).toHaveLength(2); });
`,
  "lib/read.sh": "echo stage\n",
  "playwright.config.ts": `import { defineConfig } from '@playwright/test';
import burstci from '@burstci/playwright';
import { port } from './lib/site';
export default burstci(defineConfig({
  testDir: './tests',
  globalSetup: './lib/global-setup.ts',
  reporter: 'list',
  workers: 1,
  metadata: { port: port() },
  use: { launchOptions: ${launchOptions().options} },
}), { mode: process.env.FIXTURE_MODE as 'all' | 'select' });
`,
};
