import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace } from "../../helpers/workspace";
import { installPlaywright, launchOptions, runPlaywright } from "./helpers/session";

const PORT = 4572;

const SERVER = `const http = require('http');
const { parseArgs } = require('util');
const { Worker } = require('worker_threads');
const args = (process.env.NODE_OPTIONS ?? '').split(' ').filter(Boolean);
const { values } = parseArgs({ args, strict: false });
const rebuilt = Object.entries(values).map(([name, value]) => (value === true ? '--' + name : '--' + name + '=' + value)).join(' ');
const worker = new Worker('0', { eval: true, env: { ...process.env, NODE_OPTIONS: rebuilt } });
worker.on('exit', () => {
  http.createServer((request, response) => response.end('<p>served</p>')).listen(${PORT});
});
`;

const SPEC = `const { test, expect } = require('@playwright/test');
test('served', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('p')).toHaveText('served');
});
`;

const config = () => `const { defineConfig } = require('@playwright/test');
const burstci = require('@burstci/playwright');
module.exports = burstci(defineConfig({
  testDir: './tests',
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:${PORT}', launchOptions: ${launchOptions().options} },
  webServer: { command: 'node server.js', url: 'http://127.0.0.1:${PORT}', reuseExistingServer: false },
}), { mode: process.env.FIXTURE_MODE });
`;

describe("playwright 1.65.2 with a server that rebuilds NODE_OPTIONS for its workers", () => {
  const workspace = createWorkspace({ name: "playwright-node-options", node: "current" });

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true }\n',
        ".gitignore": "node_modules/\n.burstci/\ntest-results/\nplaywright-report/\n",
        "server.js": SERVER,
        "tests/served.spec.js": SPEC,
        "playwright.config.js": config(),
      },
    });
    installPlaywright({ workspace, version: "1.65.2" });
    workspace.commit();
  });

  test("the server starts while the run records", () => {
    const { output } = runPlaywright({
      workspace,
      mode: "all",
      environment: { NODE_OPTIONS: "--use-openssl-ca" },
    });
    expect(output).not.toContain("ERR_WORKER_INVALID_EXEC_ARGV");
    expect(output).toContain("1 passed");
    expect(output).toContain("recorded dependencies of 1 test files");
  });
});
