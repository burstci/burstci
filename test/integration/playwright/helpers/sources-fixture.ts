import fs from "node:fs";
import type { Workspace } from "../../../helpers/workspace";
import { installPlaywright, launchOptions } from "./session";

const MAPPED_SOURCES = [
  "base64",
  "percent",
  "webpack",
  "fileurl",
  "rooted",
  "absolute",
  "nullable",
  "memory",
  "inline",
  "vite",
];

const FILES: Record<string, string> = {
  "package.json": '{ "name": "fixture", "private": true }\n',
  "out/located.js": "window.located = 1;\n",
  ".gitignore": "node_modules/\n.burstci/\ntest-results/\nplaywright-report/\n",
  "generate.js": `const fs = require('fs'), path = require('path');
const root = __dirname;
const map = (sources, extra = {}) => JSON.stringify({ version: 3, sources, names: [], mappings: '', ...extra });
const script = (name, mapUrl) => \`window.\${name} = 1;\\n//# sourceMappingURL=\${mapUrl}\\n\`;
const write = (file, text) => fs.writeFileSync(path.join(root, 'public', file), text);
write('base64.js', script('base64', \`data:application/json;base64,\${Buffer.from(map(['../src/base64.ts', ''])).toString('base64')}\`));
write('percent.js', script('percent', \`data:application/json,\${encodeURIComponent(map(['../src/percent.ts']))}\`));
write('webpack.js', script('webpack', 'webpack.js.map'));
write('webpack.js.map', map(['webpack://fixture/./src/webpack.ts']));
write('fileurl.js', script('fileurl', 'fileurl.js.map'));
write('fileurl.js.map', map([\`file://\${root}/src/fileurl.ts\`]));
write('rooted.js', script('rooted', 'maps/rooted.js.map'));
write('maps/rooted.js.map', map(['rooted.ts'], { sourceRoot: '../../src' }));
write('absolute.js', script('absolute', 'absolute.js.map'));
write('absolute.js.map', map([\`\${root}/src/absolute.ts\`]));
write('nullable.js', script('nullable', 'nullable.js.map'));
write('nullable.js.map', map([null, '../src/nullable.ts']));
write('twin.js', 'window.twin = 1;');
write('nested/twin.js', 'window.nestedTwin = 1;');
const scripts = ['base64', 'percent', 'webpack', 'fileurl', 'rooted', 'absolute', 'nullable', 'memory', 'memory-map', 'memory-inline', 'broken-map', 'missing-map', 'located', 'nested/twin', 'twin', '%E0%A4%A']
  .map((name) => \`<script src="/\${name}.js"></script>\`)
  .join('');
write('maps.html', \`<body>\${scripts}<script src="/@fs\${root}/src/vite.ts"></script><script>eval('window.evaluated = 1')</script></body>\`);
`,
  "server.js": `const http = require('http'), fs = require('fs'), path = require('path');
const map = (sources) => JSON.stringify({ version: 3, sources, names: [], mappings: '' });
const memory = {
  '/memory.js': 'window.memory = 1;',
  '/memory-map.js': 'window.memoryMap = 1;\\n//# sourceMappingURL=/memory-map.js.map',
  '/memory-map.js.map': map(['src/memory.ts', 'http://[', '%E0%A4%A.ts']),
  '/memory-inline.js': \`window.memoryInline = 1;\\n//# sourceMappingURL=data:application/json,\${encodeURIComponent(map(['src/inline.ts']))}\`,
  '/broken-map.js': 'window.broken = 1;\\n//# sourceMappingURL=/broken-map.js.map',
  '/broken-map.js.map': 'not json',
  '/missing-map.js': 'window.missing = 1;\\n//# sourceMappingURL=/nothing.js.map',
  '/located.js': 'window.located = 1;',
  '/%E0%A4%A.js': 'window.malformed = 1;',
};
const decoded = (url) => {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
};
http.createServer((request, response) => {
  const url = decoded(request.url.split('?')[0]);
  const type = url.endsWith('.html') ? 'text/html' : url.endsWith('.map') ? 'application/json' : 'text/javascript';
  response.setHeader('content-type', type);
  if (memory[url]) return response.end(memory[url]);
  const file = url.startsWith('/@fs/') ? url.slice(4) : path.join(__dirname, 'public', url);
  if (!fs.existsSync(file)) { response.statusCode = 404; return response.end(); }
  response.end(fs.readFileSync(file));
}).listen(4571);
`,
  "tests/maps.spec.js": `const { test, expect } = require('@playwright/test');
test('maps', async ({ page }) => {
  await page.goto('/maps.html');
  await expect.poll(() => page.evaluate(() => window.evaluated)).toBe(1);
  await page.goto('/maps.html');
  await expect.poll(() => page.evaluate(() => window.evaluated)).toBe(1);
});
`,
  "tests/plain.spec.js": `const { test, expect } = require('@playwright/test');
test('plain', async () => {
  require('child_process').execFileSync(process.execPath, ['-e', '0']);
  expect(process.env.FAIL_PLAIN ? 0 : 1).toBe(1);
});
`,
  "tests/persistent.spec.js": `const { test, expect, chromium } = require('@playwright/test');
const os = require('os'), path = require('path'), fs = require('fs');
test('persistent', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'burstci-persistent-'));
  const context = await chromium.launchPersistentContext(directory, test.info().project.use.launchOptions);
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:4571/maps.html');
  await expect.poll(() => page.evaluate(() => window.evaluated)).toBe(1);
  await context.close();
});
`,
};

const config = () => ({
  text: `const { defineConfig } = require('@playwright/test');
const burstci = require('@burstci/playwright');
module.exports = burstci(defineConfig({
  testDir: './tests',
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:4571', launchOptions: ${launchOptions().options} },
  webServer: { command: 'node server.js', url: 'http://127.0.0.1:4571/maps.html', reuseExistingServer: false },
}), { mode: process.env.FIXTURE_MODE });
`,
});

export const prepareSourcesFixture = ({
  workspace,
  version,
}: {
  workspace: Workspace;
  version: string;
}) => {
  workspace.reset();
  workspace.write({
    files: {
      ...FILES,
      ...Object.fromEntries(
        MAPPED_SOURCES.map((name) => [`src/${name}.ts`, `window.${name} = 1;\n`]),
      ),
      "tests/again.spec.js": FILES["tests/maps.spec.js"],
      "playwright.config.js": config().text,
    },
  });
  ["public/maps", "public/nested"].forEach((directory) => {
    fs.mkdirSync(workspace.inside({ file: directory }).filePath, { recursive: true });
  });
  workspace.succeed({ command: "node", args: ["generate.js"] });
  installPlaywright({ workspace, version });
  workspace.commit();
};
