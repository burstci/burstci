import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, REPOSITORY } from "../../helpers/workspace";
import { runVitest } from "./helpers/session";

const VERSION = "5.1.2";
const ALL = ["test/a.test.ts", "test/b.test.ts", "test/c.test.ts"];
const MS_TESTS = ["test/b.test.ts", "test/c.test.ts"];

describe(`vitest ${VERSION} with pnpm`, () => {
  const workspace = createWorkspace({ name: "vitest-pnpm", node: "current" });
  const movedLockfile = `${workspace.directory}.lock`;
  const run = ({ mode }: { mode: "all" | "select" }) => runVitest({ workspace, mode });
  const pnpm = ({ args }: { args: string[] }) => workspace.succeed({ command: "pnpm", args });
  const reinstall = () => {
    workspace.git({ args: ["checkout", "-q", "."] });
    pnpm({ args: ["install"] });
  };
  const packed = ({ packageName }: { packageName: string }) => {
    const packs = workspace.inside({ file: ".packs" }).filePath;
    fs.mkdirSync(packs, { recursive: true });
    workspace.succeed({
      command: "pnpm",
      args: [
        "--dir",
        path.join(REPOSITORY, "packages", packageName),
        "pack",
        "--pack-destination",
        packs,
      ],
    });
    const [tarball] = fs
      .readdirSync(packs)
      .filter((name) => name.startsWith(`burstci-${packageName}-`));
    return { tarball: path.join(packs, tarball) };
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        "test/a.test.ts":
          "import { test, expect } from 'vitest'\nimport leftPad from 'left-pad'\ntest('a', () => expect(leftPad('1', 2, '0')).toBe('01'))\n",
        "test/b.test.ts":
          "import { test, expect } from 'vitest'\nimport ms from 'ms'\ntest('b', () => expect(ms('1s')).toBe(1000))\n",
        "test/c.test.ts":
          "import fs from 'node:fs'\nimport { test, expect } from 'vitest'\ntest('c', () => expect(fs.readFileSync('gen/ms.txt', 'utf8')).toBe('60000'))\n",
        "test/global-setup.ts":
          "import { execFileSync } from 'node:child_process'\nexport default () => {\n  execFileSync(process.execPath, ['generate.mjs'])\n}\n",
        "generate.mjs":
          "import fs from 'node:fs'\nimport ms from 'ms'\nfs.mkdirSync('gen', { recursive: true })\nfs.writeFileSync('gen/ms.txt', String(ms('1m')))\n",
        "vitest.config.ts":
          "import { defineConfig } from 'vitest/config'\nimport burstci from '@burstci/vitest'\nexport default defineConfig({ plugins: [burstci({ mode: process.env.FIXTURE_MODE })], test: { globalSetup: ['test/global-setup.ts'] } })\n",
        ".gitignore": "node_modules/\n.burstci/\n.packs/\ngen/\n",
      },
    });
    const core = packed({ packageName: "core" });
    const plugin = packed({ packageName: "vitest" });
    workspace.write({
      files: { "pnpm-workspace.yaml": `overrides:\n  "@burstci/core": "file:${core.tarball}"\n` },
    });
    pnpm({ args: ["add", "--save-exact", "left-pad@1.3.0", "ms@2.1.3"] });
    pnpm({
      args: [
        "add",
        "--save-dev",
        "--save-exact",
        `vitest@${VERSION}`,
        core.tarball,
        plugin.tarball,
      ],
    });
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
    expect(tests).toEqual(["test/a.test.ts"]);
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
    expect(run({ mode: "select" }).tests).toEqual(ALL);
  });

  test("an added lockfile runs every test that uses a package", () => {
    run({ mode: "all" });
    fs.renameSync(movedLockfile, workspace.inside({ file: "pnpm-lock.yaml" }).filePath);
    const { tests } = run({ mode: "select" });
    run({ mode: "all" });
    expect(tests).toEqual(ALL);
  });

  test("a resolve field of the root package.json runs everything", () => {
    const manifest = JSON.parse(workspace.read({ file: "package.json" }).text);
    workspace.write({
      files: { "package.json": JSON.stringify({ ...manifest, name: "renamed" }) },
    });
    const { output, tests } = run({ mode: "select" });
    workspace.git({ args: ["checkout", "-q", "package.json"] });
    expect(tests).toEqual(ALL);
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
