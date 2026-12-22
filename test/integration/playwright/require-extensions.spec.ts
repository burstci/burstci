import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace } from "../../helpers/workspace";
import { installPlaywright, launchOptions, runPlaywright } from "./helpers/session";

const PORT = 4573;
const LATE_PORT = 4574;

const REGISTER = `const fs = require('fs')
require.extensions['.page'] = (module, filename) => module._compile(fs.readFileSync(filename, 'utf8'), filename)
`;

const server = ({ port }: { port: number }) => `const http = require('http')
http.createServer((request, response) => response.end('<p>served</p>')).listen(${port})
`;

const SPEC = `const { execFileSync } = require('child_process');
const { test, expect } = require('@playwright/test');
test('served', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('p')).toHaveText('served');
});
test('late child', () => {
  const output = execFileSync(process.execPath, ['--no-experimental-require-module', '-e', 'process.stdout.write("late")'], { encoding: 'utf8' });
  expect(output).toBe('late');
});
`;
const config = () => `const { defineConfig } = require('@playwright/test');
const burstci = require('@burstci/playwright');
module.exports = burstci(defineConfig({
  testDir: './tests',
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:${PORT}', launchOptions: ${launchOptions().options} },
  webServer: [
    { command: 'node --require ./register.js server.page', url: 'http://127.0.0.1:${PORT}', reuseExistingServer: false },
    { command: 'node --no-experimental-require-module late.js', url: 'http://127.0.0.1:${LATE_PORT}', reuseExistingServer: false },
  ],
}), { mode: process.env.FIXTURE_MODE });
`;

describe("playwright 1.65.2 with servers loaded through require extensions or without require of ES modules", () => {
  const workspace = createWorkspace({ name: "playwright-require-extensions", node: "current" });

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true }\n',
        ".gitignore": "node_modules/\n.burstci/\ntest-results/\nplaywright-report/\n",
        "register.js": REGISTER,
        "server.page": server({ port: PORT }),
        "late.js": server({ port: LATE_PORT }),
        "tests/served.spec.js": SPEC,
        "playwright.config.js": config(),
      },
    });
    installPlaywright({ workspace, version: "1.65.2" });
    workspace.commit();
  });

  test("the server starts while the run records", () => {
    const { output } = runPlaywright({ workspace, mode: "all" });
    expect(output).not.toContain("ERR_UNKNOWN_FILE_EXTENSION");
    expect(output).not.toMatch(/burstci: .* failed/);
    expect(output).toContain("2 passed");
    expect(output).toContain("recorded dependencies of 1 test files");
  });
});
