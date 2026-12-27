import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, ranTests } from "../../helpers/workspace";
import { FILES, SHOP } from "./helpers/functions-fixture";
import { installPlaywright, PLAYWRIGHT_VERSIONS, runPlaywright } from "./helpers/session";

const TEST_RESULT = /[✓✘] .*?([a-z]-[a-z]+\.spec\.ts)/g;
const EVERY_TEST = [
  "a-page.spec.ts",
  "b-total.spec.ts",
  "c-discount.spec.ts",
  "d-import.spec.ts",
  "e-read.spec.ts",
];

describe.each(PLAYWRIGHT_VERSIONS)("playwright $version functions", ({ version, node }) => {
  const workspace = createWorkspace({ name: `playwright-functions-${version}`, node });
  const run = ({
    mode,
    environment,
  }: {
    mode: "all" | "select";
    environment?: Record<string, string>;
  }) => {
    const { output } = runPlaywright({ workspace, mode, environment });
    return { output, ...ranTests({ output, pattern: TEST_RESULT }) };
  };
  const select = ({ from, to }: { from: string; to: string }) => {
    workspace.write({ files: { "lib/shop.ts": SHOP.replace(from, to) } });
    const result = run({ mode: "select" });
    workspace.write({ files: { "lib/shop.ts": SHOP } });
    return result;
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({ files: FILES });
    installPlaywright({ workspace, version });
    workspace.commit();
    const { output, tests } = run({ mode: "all" });
    expect(tests).toEqual(EVERY_TEST);
    expect(output).not.toContain("✘");
    expect(output).not.toContain("recording problem");
  });

  test("a change inside a helper runs the tests from its first call in the worker", () => {
    const { tests, output } = select({ from: "price - 1", to: "price - 1 * 1" });
    expect(tests).toEqual(EVERY_TEST.slice(2));
    expect(output).toContain("running 3 of 5");
    expect(select({ from: "price * 2", to: "2 * price" }).tests).toEqual(EVERY_TEST.slice(1));
  });

  test("a function sent to the page counts as called", () => {
    expect(select({ from: '"shop"', to: 'String("shop")' }).tests).toEqual(EVERY_TEST);
  });

  test("a change inside a function no test calls runs the tests that read the file", () => {
    expect(select({ from: "=> 0", to: "=> 1" }).tests).toEqual(["e-read.spec.ts"]);
  });

  test("a change outside functions runs every test that loads the file", () => {
    expect(select({ from: "class Cart", to: "class Cart extends Object" }).tests).toEqual(
      EVERY_TEST,
    );
  });

  test("an error in a helper points at its place in the source", () => {
    const line = SHOP.split("\n")[3];
    workspace.write({
      files: {
        "tests/f-fail.spec.ts":
          "import { test } from '@playwright/test';\nimport { Cart } from '../lib/shop';\ntest('fail', () => new Cart().fail('no stock'));\n",
      },
    });
    const { output } = run({ mode: "all" });
    workspace.remove({ file: "tests/f-fail.spec.ts" });
    expect(output).toContain(`shop.ts:4:${line.indexOf("new Error") + 1}`);
  });

  test("a source transform of your own stays in place and whole files count", () => {
    const { output } = run({
      mode: "all",
      environment: {
        PW_TEST_SOURCE_TRANSFORM: workspace.inside({ file: "lib/other-transform.js" }).filePath,
        PW_TEST_SOURCE_TRANSFORM_SCOPE: workspace.directory,
      },
    });
    const { tests } = select({ from: "=> 0", to: "=> 1" });
    run({ mode: "all" });
    expect(output).not.toContain("✘");
    expect(tests).toEqual(EVERY_TEST);
  });
});
