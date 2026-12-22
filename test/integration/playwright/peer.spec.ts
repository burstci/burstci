import fs from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci } from "../../helpers/workspace";
import { runPlaywright } from "./helpers/session";

const SPEC = `const { test, expect } = require('playwright/test');
test('adds', () => {
  expect(1 + 1).toBe(2);
});
`;

const CONFIG = `const { defineConfig } = require('playwright/test');
const burstci = require('@burstci/playwright');
module.exports = burstci(defineConfig({
  testDir: './tests',
  reporter: 'list',
}), { mode: process.env.FIXTURE_MODE });
`;

describe("playwright 1.65.2 installed without @playwright/test", () => {
  const workspace = createWorkspace({ name: "playwright-peer", node: "current" });

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true }\n',
        ".gitignore": "node_modules/\n.burstci/\ntest-results/\n",
        "tests/adds.spec.js": SPEC,
        "playwright.config.js": CONFIG,
      },
    });
    workspace.succeed({ command: "npm", args: ["install", "--save-dev", "playwright@1.65.2"] });
    installBurstci({ workspace, packages: ["core", "playwright"] });
    workspace.commit();
  });

  test("adding burstci keeps the installed playwright", () => {
    const { filePath } = workspace.inside({ file: "node_modules/@playwright/test" });
    expect(fs.existsSync(filePath)).toBe(false);
    const { output } = runPlaywright({ workspace, mode: "all" });
    expect(output).toContain("1 passed");
    expect(output).toContain("recorded dependencies of 1 test files");
  });
});
