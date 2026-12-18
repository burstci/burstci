import fs from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci, ranTests } from "../../helpers/workspace";
import { RUNNER } from "./helpers/fixture";

const HELPER_COUNT = 60_000;
const LAST_HELPER = HELPER_COUNT - 1;

const helperOf = ({ index }: { index: number }) =>
  `  function helper${index}(value) {\n    return value + ${index}\n  }\n`;

const BUNDLE = `(function () {\n${Array.from({ length: HELPER_COUNT }, (_, index) => helperOf({ index })).join("")}  module.exports = { first: helper0, last: helper${LAST_HELPER} }\n})()\n`;

const callerOf = ({ name }: { name: string }) =>
  `import assert from 'node:assert'\nimport { createRequire } from 'node:module'\nconst bundle = createRequire(import.meta.url)('../vendor/bundle.cjs')\nassert.equal(typeof bundle.${name}(1), 'number')\n`;

describe("core large files on the latest Node", () => {
  const workspace = createWorkspace({ name: "core-large-files", node: "current" });

  const timedRun = ({ mode }: { mode: "all" | "select" }) => {
    const started = performance.now();
    const { output } = workspace.run({
      command: "node",
      args: ["runner.mjs"],
      environment: { FIXTURE_MODE: mode },
    });
    return { seconds: (performance.now() - started) / 1000, ...ranTests({ output }) };
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        ".gitignore": "node_modules/\n.burstci/\n",
        "runner.mjs": fs.readFileSync(RUNNER, "utf8"),
        "vendor/bundle.cjs": BUNDLE,
        "test/first.test.mjs": callerOf({ name: "first" }),
        "test/last.test.mjs": callerOf({ name: "last" }),
      },
    });
    installBurstci({ workspace, packages: ["core"] });
    workspace.commit();
  });

  test("recording a file with tens of thousands of functions takes seconds", () => {
    const { seconds, tests } = timedRun({ mode: "all" });
    expect(tests).toEqual(["test/first.test.mjs", "test/last.test.mjs"]);
    expect(seconds).toBeLessThan(30);
  });

  test("a change inside one function of that file runs only the test that called it", () => {
    workspace.write({
      files: {
        "vendor/bundle.cjs": BUNDLE.replace(
          `return value + ${LAST_HELPER}`,
          `return value - ${LAST_HELPER}`,
        ),
      },
    });
    const { seconds, tests } = timedRun({ mode: "select" });
    workspace.git({ args: ["checkout", "-q", "--", "."] });
    expect(tests).toEqual(["test/last.test.mjs"]);
    expect(seconds).toBeLessThan(30);
  });
});
