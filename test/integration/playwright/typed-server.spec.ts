import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace } from "../../helpers/workspace";
import { installPlaywright, launchOptions, runPlaywright } from "./helpers/session";

const PORT = 4575;

const SERVER = `import http from 'http';

const server = http.createServer((request, response) => {
  response.end('<p>typed</p>');
});

server.listen(Number(process.env.PORT), () => {
  process.stdout.write('listening');
});
`;

const TSCONFIG = `{
  "compilerOptions": {
    "target": "es2021",
    "module": "commonjs",
    "esModuleInterop": true,
    "strict": true,
    "types": ["node"],
    "skipLibCheck": true
  }
}
`;

const SPEC = `const { test, expect } = require('@playwright/test');
test('served', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('p')).toHaveText('typed');
});
`;

const CONFIG = `const { defineConfig } = require('@playwright/test');
const burstci = require('@burstci/playwright');
module.exports = burstci(defineConfig({
  testDir: './tests',
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:${PORT}', launchOptions: ${launchOptions().options} },
  webServer: {
    command: 'npx ts-node server.ts',
    env: { PORT: '${PORT}' },
    url: 'http://127.0.0.1:${PORT}',
    reuseExistingServer: false,
  },
}), { mode: process.env.FIXTURE_MODE });
`;

describe("playwright 1.65.2 with a server that ts-node type checks", () => {
  const workspace = createWorkspace({ name: "playwright-typed-server", node: "current" });

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "commonjs" }\n',
        ".gitignore": "node_modules/\n.burstci/\ntest-results/\nplaywright-report/\n",
        "tsconfig.json": TSCONFIG,
        "server.ts": SERVER,
        "tests/served.spec.js": SPEC,
        "playwright.config.js": CONFIG,
      },
    });
    installPlaywright({
      workspace,
      version: "1.65.2",
      extraPackages: ["typescript@6.0.3", "ts-node@10.9.2", "@types/node@22.20.7"],
    });
    workspace.commit();
  });

  test("the server compiles while the run records", () => {
    const { output } = runPlaywright({ workspace, mode: "all" });
    expect(output).not.toContain("TSError");
    expect(output).toContain("1 passed");
    expect(output).toContain("recorded dependencies of 1 test files");
  });
});
