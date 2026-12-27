import { beforeAll, describe, expect, test } from "vitest";
import { createFunctionsSession } from "./helpers/functions-session";
import { FILES } from "./helpers/outside-fixture";
import { PLAYWRIGHT_VERSIONS } from "./helpers/session";

const EVERY_TEST = ["a-site.spec.ts", "b-account.spec.ts", "c-close.spec.ts", "d-route.spec.ts"];

describe.each(PLAYWRIGHT_VERSIONS)(
  "playwright $version calls outside tests",
  ({ version, node }) => {
    const { run, select, prepare } = createFunctionsSession({
      name: "playwright-outside",
      version,
      node,
      files: FILES,
      everyTest: EVERY_TEST,
    });

    beforeAll(prepare);

    test("a function the global setup calls runs every test", () => {
      expect(
        select({ file: "lib/stage.ts", from: '"seeded"', to: 'String("seeded")' }).tests,
      ).toEqual(EVERY_TEST);
    });

    test("a function called while the worker shuts down runs every test", () => {
      expect(
        select({ file: "lib/stage.ts", from: '"released"', to: 'String("released")' }).tests,
      ).toEqual(EVERY_TEST);
    });

    test("a program started from a page callback counts whole files", () => {
      expect(select({ file: "lib/stage.ts", from: '"shop"', to: 'String("shop")' }).tests).toEqual([
        "d-route.spec.ts",
      ]);
    });

    test("a file the config loads counts as a whole file", () => {
      expect(select({ file: "lib/site.ts", from: "'a'", to: "String('a')" }).tests).toContain(
        "a-site.spec.ts",
      );
    });

    test("a run of some tests in a file counts whole files", () => {
      run({ mode: "all", args: ["--grep", "opens"] });
      const { tests } = select({ file: "lib/stage.ts", from: "=> 0", to: "=> 0 * 1" });
      run({ mode: "all" });
      expect(tests).toContain("c-close.spec.ts");
      expect(select({ file: "lib/stage.ts", from: "=> 0", to: "=> 0 * 1" }).tests).not.toContain(
        "b-account.spec.ts",
      );
    });
  },
);
