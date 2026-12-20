import fs from "node:fs";
import type { Workspace } from "../../../helpers/workspace";
import { installPlaywright, launchOptions } from "./session";

const EXECUTABLE = 0o755;

const FILES: Record<string, string> = {
  "package.json":
    '{ "name": "fixture", "private": true, "scripts": { "build": "node build.js" } }\n',
  "site/package.json": '{ "name": "site", "private": true }\n',
  "web/a.js": 'export const a = () => "A";\n',
  "web/shared.js": 'export const shared = (x) => x + "!";\n',
  "web/b.js": 'import { shared } from "./shared.js"; export const b = () => shared("B");\n',
  "web/page-a.js": 'import { a } from "./a.js"; document.body.textContent = a();\n',
  "web/page-b.js": 'import { b } from "./b.js"; document.body.textContent = b();\n',
  "web/banner.txt": "hello\n",
  "web/setup-data.json": '{"ok":true}\n',
  "tests/fixtures/x.json": '{"v":1}\n',
  ".gitignore": "node_modules/\n.burstci/\ndist/\ntest-results/\nplaywright-report/\n",
  "build.js": `const fs = require('fs');
require('esbuild').buildSync({ entryPoints: ['web/page-a.js', 'web/page-b.js'], bundle: true, sourcemap: true, outdir: 'site/dist', format: 'iife' });
fs.writeFileSync('site/dist/banner.txt', fs.readFileSync('web/banner.txt', 'utf8'));
for (const p of ['a', 'b']) fs.writeFileSync(\`site/dist/\${p}.html\`, \`<body><script src="/page-\${p}.js"></script></body>\`);
`,
  "lib/srv.js": `exports.data = () => ({ n: 1 });
`,
  "lib/users.js": `exports.makeUsers = () => [{ name: 'user' }];
`,
  "lib/helper.js": `const { makeUsers } = require('./users');
exports.users = makeUsers();
`,
  "tests/usersone.spec.js": `const { test, expect } = require('@playwright/test');
const { users } = require('../lib/helper');
test('users one', async () => { expect(users.length).toBe(1); });
`,
  "tests/userstwo.spec.js": `const { test, expect } = require('@playwright/test');
const { users } = require('../lib/helper');
test('users two', async () => { expect(users.length).toBe(1); });
`,
  "server.js": `const http = require('http'), fs = require('fs'), path = require('path');
const { data } = require('./lib/srv');
http.createServer((q, r) => {
  if (q.url === '/api/data') return r.end(JSON.stringify(data()));
  const f = path.join(__dirname, 'site', 'dist', q.url === '/' ? 'a.html' : q.url);
  if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); }
  r.setHeader('content-type', f.endsWith('.js') ? 'text/javascript' : f.endsWith('.map') ? 'application/json' : 'text/html');
  r.end(fs.readFileSync(f));
}).listen(4570);
`,
  "tests/setup.spec.js": `const { test, expect } = require('@playwright/test');
const fs = require('fs'), path = require('path');
test('setup', async () => { expect(JSON.parse(fs.readFileSync(path.join(__dirname, '../web/setup-data.json'), 'utf8')).ok).toBe(true); });
`,
  "tests/a.spec.js": `const { test, expect } = require('@playwright/test');
test('a page', async ({ page }) => { await page.goto('/a.html'); await expect(page.locator('body')).toHaveText('A'); });
`,
  "tests/b.spec.js": `const { test, expect } = require('@playwright/test');
test('b page', async ({ page }) => { await page.goto('/b.html'); await expect(page.locator('body')).toHaveText('B!'); });
`,
  "tests/api.spec.js": `const { test, expect } = require('@playwright/test');
test('api', async ({ request }) => { expect(await (await request.get('/api/data')).json()).toEqual({ n: 1 }); });
`,
  "tests/c.spec.js": `const { test, expect, _electron } = require('@playwright/test');
const fs = require('fs'), path = require('path');
test('c fixture', async () => {
  if (process.env.FIXTURE_ELECTRON) {
    test.fail();
    await _electron.launch({ executablePath: path.join(__dirname, '../tools/fake-electron') });
  }
  expect(JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/x.json'), 'utf8')).v).toBe(1);
});
`,
  "tools/fake-electron": "#!/bin/sh\nexit 1\n",
};

const config = () => ({
  text: `const { defineConfig } = require('@playwright/test');
const burstci = require('@burstci/playwright');
module.exports = burstci(defineConfig({
  testDir: './tests',
  reporter: 'list',
  workers: 2,
  use: { baseURL: 'http://127.0.0.1:4570', launchOptions: ${launchOptions().options} },
  webServer: { command: 'node server.js', url: 'http://127.0.0.1:4570/a.html', reuseExistingServer: false },
  projects: [{ name: 'setup', testMatch: /setup\\.spec\\.js/ }, { name: 'main', testIgnore: /(setup|users[a-z]+)\\.spec\\.js/, dependencies: ['setup'] }, { name: 'users', testMatch: /users[a-z]+\\.spec\\.js/ }],
}), { mode: process.env.FIXTURE_MODE });
`,
});

export const preparePagesFixture = ({
  workspace,
  version,
}: {
  workspace: Workspace;
  version: string;
}) => {
  workspace.reset();
  workspace.write({ files: { ...FILES, "playwright.config.js": config().text } });
  fs.chmodSync(workspace.inside({ file: "tools/fake-electron" }).filePath, EXECUTABLE);
  installPlaywright({ workspace, version, extraPackages: ["esbuild"] });
  workspace.commit();
};
