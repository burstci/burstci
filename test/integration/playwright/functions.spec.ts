import { beforeAll, describe, expect, test } from "vitest";
import { FILES, SHOP } from "./helpers/functions-fixture";
import { createFunctionsSession } from "./helpers/functions-session";
import { PLAYWRIGHT_VERSIONS } from "./helpers/session";

const EVERY_TEST = [
  "a-page.spec.ts",
  "b-total.spec.ts",
  "c-discount.spec.ts",
  "d-import.spec.ts",
  "e-read.spec.ts",
];

describe.each(PLAYWRIGHT_VERSIONS)("playwright $version functions", ({ version, node }) => {
  const { run, select, prepare, workspace } = createFunctionsSession({
    name: "playwright-functions",
    version,
    node,
    files: FILES,
    everyTest: EVERY_TEST,
  });

  beforeAll(prepare);

  test("a change inside a helper runs the tests from its first call in the worker", () => {
    const { tests, output } = select({
      file: "lib/shop.ts",
      from: "price - 1",
      to: "price - 1 * 1",
    });
    expect(tests).toEqual(EVERY_TEST.slice(2));
    expect(output).toContain("running 3 of 5");
    expect(select({ file: "lib/shop.ts", from: "price * 2", to: "2 * price" }).tests).toEqual(
      EVERY_TEST.slice(1),
    );
  });

  test("a function sent to the page counts as called", () => {
    expect(select({ file: "lib/shop.ts", from: '"shop"', to: 'String("shop")' }).tests).toEqual(
      EVERY_TEST,
    );
  });

  test("a change inside a function no test calls runs the tests that read the file", () => {
    expect(select({ file: "lib/shop.ts", from: "=> 0", to: "=> 1" }).tests).toEqual([
      "e-read.spec.ts",
    ]);
  });

  test("a change outside functions runs every test that loads the file", () => {
    expect(
      select({ file: "lib/shop.ts", from: "class Cart", to: "class Cart extends Object" }).tests,
    ).toEqual(EVERY_TEST);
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
    const { tests } = select({ file: "lib/shop.ts", from: "=> 0", to: "=> 1" });
    run({ mode: "all" });
    expect(output).not.toContain("✘");
    expect(tests).toEqual(EVERY_TEST);
  });
});
