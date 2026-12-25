import fs from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci, ranTests } from "../../helpers/workspace";
import { RUNNER } from "./helpers/fixture";

const SETUPS = [
  {
    name: "only installs packages released before a cutoff",
    directory: "core-release-age",
    packageJson: '{ "name": "fixture", "private": true, "type": "module" }\n',
    npmrc: "before=2026-11-01\n",
  },
  {
    name: "holds the oldest supported dependency versions",
    directory: "core-oldest-dependencies",
    packageJson:
      '{ "name": "fixture", "private": true, "type": "module", "overrides": { "oxc-parser": "0.110.0", "zod": "4.0.0" } }\n',
    npmrc: "",
  },
];

describe.each(SETUPS)("core in a project that $name", ({ directory, packageJson, npmrc }) => {
  const workspace = createWorkspace({ name: directory, node: "current" });
  const run = ({ mode }: { mode: "all" | "select" }) => {
    const { output } = workspace.run({
      command: "node",
      args: ["runner.mjs"],
      environment: { FIXTURE_MODE: mode },
    });
    return { output, ...ranTests({ output }) };
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": packageJson,
        ".npmrc": npmrc,
        "runner.mjs": fs.readFileSync(RUNNER, "utf8"),
        "src/math.mjs": "export const double = (value) => value * 2\n",
        "src/text.mjs": "export const shout = (value) => value.toUpperCase()\n",
        "test/a.test.mjs":
          "import assert from 'node:assert'\nimport { double } from '../src/math.mjs'\nassert.equal(double(2), 4)\n",
        "test/b.test.mjs":
          "import assert from 'node:assert'\nimport { shout } from '../src/text.mjs'\nassert.equal(shout('a'), 'A')\n",
        ".gitignore": "node_modules/\n.burstci/\n",
      },
    });
    installBurstci({ workspace, packages: ["core"] });
    workspace.commit();
    run({ mode: "all" });
  });

  test("burstci installs and selects only the tests that read a changed file", () => {
    workspace.write({
      files: { "src/math.mjs": "export const double = (value) => value + value\n" },
    });
    expect(run({ mode: "select" }).tests).toEqual(["test/a.test.mjs"]);
  });
});
