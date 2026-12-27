import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, ranTests } from "../../helpers/workspace";
import { installPlaywright, runPlaywright } from "./helpers/session";

const FILE_COUNT = 1500;
const MODULE_DIRECTORY =
  "tests/features/a-fairly-long-feature-name/with/a/deep/directory/structure";
const TEST_RESULT = / (tests\/\S+\.spec\.js):\d+:\d+ ›/g;

const moduleFiles = () =>
  Object.fromEntries(
    Array.from({ length: FILE_COUNT }, (_, index) => [
      [`${MODULE_DIRECTORY}/module${index}/value.js`, `module.exports = () => ${index}\n`],
      [
        `${MODULE_DIRECTORY}/module${index}/value.spec.js`,
        `const { test, expect } = require('@playwright/test')\ntest('value', () => expect(require('./value')()).toBe(${index}))\n`,
      ],
    ]).flat(),
  );

const CONFIG = `const { defineConfig } = require('@playwright/test');
const burstci = require('@burstci/playwright');
module.exports = burstci(defineConfig({ testDir: './tests', reporter: 'list', workers: 2 }), { mode: process.env.FIXTURE_MODE });
`;

describe("playwright 1.65.2 with many test files", () => {
  const workspace = createWorkspace({ name: "playwright-many-files", node: "current" });

  const run = ({ mode }: { mode: "all" | "select" }) => {
    const { output } = runPlaywright({ workspace, mode });
    return { output, ...ranTests({ output, pattern: TEST_RESULT }) };
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true }\n',
        "playwright.config.js": CONFIG,
        ".gitignore": "node_modules/\n.burstci/\ntest-results/\n",
        ...moduleFiles(),
      },
    });
    installPlaywright({ workspace, version: "1.65.2" });
    workspace.commit();
  });

  test("runs the one changed test when thousands are skipped", () => {
    run({ mode: "all" });
    workspace.append({
      file: `${MODULE_DIRECTORY}/module7/value.js`,
      content: "globalThis.changed = 1\n",
    });
    const { output, tests } = run({ mode: "select" });
    expect(output).not.toContain("E2BIG");
    expect(tests).toContain(`${MODULE_DIRECTORY}/module7/value.spec.js`);
    expect(tests.length).toBeLessThan(FILE_COUNT / 2);
  });
});
