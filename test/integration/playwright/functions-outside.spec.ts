import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, ranTests } from "../../helpers/workspace";
import { FILES } from "./helpers/outside-fixture";
import { installPlaywright, PLAYWRIGHT_VERSIONS, runPlaywright } from "./helpers/session";

const TEST_RESULT = /[✓✘] .*?([a-z]-[a-z]+\.spec\.ts)/g;
const EVERY_TEST = ["a-site.spec.ts", "b-account.spec.ts", "c-close.spec.ts", "d-route.spec.ts"];

describe.each(PLAYWRIGHT_VERSIONS)(
  "playwright $version calls outside tests",
  ({ version, node }) => {
    const workspace = createWorkspace({ name: `playwright-outside-${version}`, node });
    const run = ({ mode, args }: { mode: "all" | "select"; args?: string[] }) => {
      const { output } = runPlaywright({ workspace, mode, args });
      return { output, ...ranTests({ output, pattern: TEST_RESULT }) };
    };
    const select = ({
      from,
      to,
      file,
    }: {
      from: string;
      to: string;
      file?: keyof typeof FILES;
    }) => {
      const target = file ?? "lib/stage.ts";
      workspace.write({ files: { [target]: FILES[target].replace(from, to) } });
      const { tests } = run({ mode: "select" });
      workspace.write({ files: { [target]: FILES[target] } });
      return { tests };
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

    test("a function the global setup calls runs every test", () => {
      expect(select({ from: '"seeded"', to: 'String("seeded")' }).tests).toEqual(EVERY_TEST);
    });

    test("a function called while the worker shuts down runs every test", () => {
      expect(select({ from: '"released"', to: 'String("released")' }).tests).toEqual(EVERY_TEST);
    });

    test("a program started from a page callback counts whole files", () => {
      expect(select({ from: '"shop"', to: 'String("shop")' }).tests).toEqual(["d-route.spec.ts"]);
    });

    test("a file the config loads counts as a whole file", () => {
      expect(select({ file: "lib/site.ts", from: "'a'", to: "String('a')" }).tests).toContain(
        "a-site.spec.ts",
      );
    });

    test("a run of some tests in a file counts whole files", () => {
      run({ mode: "all", args: ["--grep", "opens"] });
      const { tests } = select({ from: "=> 0", to: "=> 0 * 1" });
      run({ mode: "all" });
      expect(tests).toContain("c-close.spec.ts");
      expect(select({ from: "=> 0", to: "=> 0 * 1" }).tests).not.toContain("b-account.spec.ts");
    });
  },
);
