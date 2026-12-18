import fs from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci, ranTests } from "../../helpers/workspace";
import { RUNNER } from "./helpers/fixture";

const ALL_TESTS = ["test/a.test.mjs", "test/b.test.mjs", "test/c.test.mjs"];
const MS_TESTS = ["test/b.test.mjs", "test/c.test.mjs"];

describe("core with pnpm", () => {
  const workspace = createWorkspace({ name: "core-pnpm", node: "current" });
  const movedLockfile = `${workspace.directory}.lock`;
  const run = ({ mode }: { mode: "all" | "select" }) => {
    const { output } = workspace.run({
      command: "node",
      args: ["runner.mjs"],
      environment: { FIXTURE_MODE: mode },
    });
    return { output, ...ranTests({ output }) };
  };
  const pnpm = ({ args }: { args: string[] }) => workspace.succeed({ command: "pnpm", args });
  const reinstall = () => {
    workspace.git({ args: ["checkout", "-q", "."] });
    pnpm({ args: ["install"] });
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        "runner.mjs": fs.readFileSync(RUNNER, "utf8"),
        "test/a.test.mjs":
          "import assert from 'node:assert'\nimport leftPad from 'left-pad'\nassert.equal(leftPad('1', 2, '0'), '01')\n",
        "test/b.test.mjs":
          "import assert from 'node:assert'\nimport ms from 'ms'\nassert.equal(ms('1s'), 1000)\n",
        "test/c.test.mjs":
          "import assert from 'node:assert'\nimport fs from 'node:fs'\nassert.equal(fs.readFileSync('gen/ms.txt', 'utf8'), '60000')\n",
        "test/setup.mjs":
          "import { execFileSync } from 'node:child_process'\nexecFileSync(process.execPath, ['generate.mjs'])\n",
        "generate.mjs":
          "import fs from 'node:fs'\nimport ms from 'ms'\nfs.mkdirSync('gen', { recursive: true })\nfs.writeFileSync('gen/ms.txt', String(ms('1m')))\n",
        ".gitignore": "node_modules/\n.burstci/\n.packs/\ngen/\n",
      },
    });
    pnpm({ args: ["add", "--save-exact", "left-pad@1.3.0", "ms@2.1.3"] });
    installBurstci({ workspace, packages: ["core"], manager: "pnpm" });
    workspace.commit();
    run({ mode: "all" });
  });

  test("no change runs nothing", () => {
    expect(run({ mode: "select" }).tests).toEqual([]);
  });

  test("a pnpm lockfile change runs only the tests that use the changed package", () => {
    pnpm({ args: ["add", "--save-exact", "left-pad@1.2.0"] });
    const { tests } = run({ mode: "select" });
    reinstall();
    expect(tests).toEqual(["test/a.test.mjs"]);
  });

  test("a package used by a generator runs the tests reading what it generated", () => {
    pnpm({ args: ["add", "--save-exact", "ms@2.1.2"] });
    const { output, tests } = run({ mode: "select" });
    reinstall();
    expect(tests).toEqual(MS_TESTS);
    expect(output).toContain("generated:gen/ms.txt <- package:ms@");
  });

  test("a removed lockfile runs every test that uses a package", () => {
    fs.renameSync(workspace.inside({ file: "pnpm-lock.yaml" }).filePath, movedLockfile);
    expect(run({ mode: "select" }).tests).toEqual(ALL_TESTS);
  });

  test("an added lockfile runs every test that uses a package", () => {
    run({ mode: "all" });
    fs.renameSync(movedLockfile, workspace.inside({ file: "pnpm-lock.yaml" }).filePath);
    const { tests } = run({ mode: "select" });
    run({ mode: "all" });
    expect(tests).toEqual(ALL_TESTS);
  });

  test("a resolve field of the root package.json runs everything", () => {
    const manifest = JSON.parse(workspace.read({ file: "package.json" }).text);
    workspace.write({
      files: { "package.json": JSON.stringify({ ...manifest, name: "renamed" }) },
    });
    const { output, tests } = run({ mode: "select" });
    workspace.git({ args: ["checkout", "-q", "package.json"] });
    expect(tests).toEqual(ALL_TESTS);
    expect(output).toContain("resolve:");
  });

  test("packages in the global virtual store", () => {
    workspace.append({ file: "pnpm-workspace.yaml", content: "enableGlobalVirtualStore: true\n" });
    pnpm({ args: ["install"] });
    run({ mode: "all" });
    pnpm({ args: ["add", "--save-exact", "ms@2.1.2"] });
    expect(run({ mode: "select" }).tests).toEqual(MS_TESTS);
  });
});
