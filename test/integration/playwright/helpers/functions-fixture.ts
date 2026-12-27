import { launchOptions } from "./session";

export const SHOP = `export const total = (price: number): number => price * 2;
export class Cart {
  discount(price: number): number { const reduced = price - 1; return reduced; }
  fail(reason: string): never { throw new Error(reason); }
}
export const label = () => (document.title = "shop");
export const unused = (): number => 0;
`;

const helperTest = ({ name, body }: { name: string; body: string }) =>
  `import { expect, test } from '@playwright/test';
import { Cart, label, total } from '../lib/shop';
test('${name}', async ({}) => { ${body} });
`;

export const FILES = {
  "package.json": '{ "name": "fixture", "private": true }\n',
  ".gitignore": "node_modules/\n.burstci/\ntest-results/\n",
  "lib/shop.ts": SHOP,
  "lib/other-transform.js": "module.exports = () => ({ visitor: {} });\n",
  "tests/a-page.spec.ts": helperTest({ name: "page", body: "" }).replace(
    "async ({}) => {  }",
    "async ({ page }) => { await page.evaluate(label); expect(await page.title()).toBe('shop'); }",
  ),
  "tests/b-total.spec.ts": helperTest({ name: "total", body: "expect(total(2)).toBe(4);" }),
  "tests/c-discount.spec.ts": helperTest({
    name: "discount",
    body: "expect(new Cart().discount(2)).toBe(1);",
  }),
  "tests/d-import.spec.ts": helperTest({
    name: "import",
    body: "expect([Cart, label, total]).toHaveLength(3);",
  }),
  "tests/e-read.spec.ts": `import fs from 'fs';
import path from 'path';
import { expect, test } from '@playwright/test';
import { Cart } from '../lib/shop';
test('read', () => {
  expect(fs.readFileSync(path.join(__dirname, '../lib/shop.ts'), 'utf8')).toContain('unused');
  expect(new Cart()).toBeTruthy();
});
`,
  "playwright.config.ts": `import { defineConfig } from '@playwright/test';
import burstci from '@burstci/playwright';
export default burstci(defineConfig({
  testDir: './tests',
  reporter: 'list',
  workers: 1,
  use: { launchOptions: ${launchOptions().options} },
}), { mode: process.env.FIXTURE_MODE as 'all' | 'select' });
`,
};
