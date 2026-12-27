import fs from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { installBurstci } from "../../helpers/workspace";
import { RUNNER } from "./helpers/fixture";
import { CORE_VERSIONS, createCoreSession } from "./helpers/session";

const copyTest = ({ call }: { call: string }) =>
  `import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const target = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'burstci-copy-')), 'shop')
${call}
`;

const FILES = {
  "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
  ".gitignore": "/node_modules/\n.burstci/\n",
  "notes.js": "notes\n",
  "shop/tea.txt": "tea\n",
  "shop/shelf/cup.txt": "cup\n",
  "linked/pot.txt": "pot\n",
  "kitchen/node_modules/rack/index.js": "rack\n",
  "locked/key.txt": "key\n",
  "pointer/first.txt": "first\n",
  "pointer/second.txt": "second\n",
  "util/types/list.txt": "list\n",
  "test/builtin.test.mjs": copyTest({
    call: "process.chdir('util')\nfs.cpSync('.', target, { recursive: true })",
  }),
  "test/file.test.mjs": copyTest({ call: "fs.cpSync('shop/tea.txt', target)" }),
  "test/installed.test.mjs": copyTest({
    call: "fs.cpSync('kitchen', target, { recursive: true })",
  }),
  "test/linked.test.mjs": copyTest({
    call: "fs.cpSync('linked', target, { recursive: true })",
  }),
  "test/locked.test.mjs": copyTest({
    call: `fs.chmodSync('locked', 0)
fs.cpSync('locked', target, { recursive: true, filter: () => false })
fs.chmodSync('locked', 0o755)`,
  }),
  "test/pointer.test.mjs": copyTest({
    call: "fs.cpSync('pointer', target, { recursive: true })",
  }),
  "test/missing.test.mjs":
    "import { execSync } from 'node:child_process'\nexecSync('cat later/tea.txt || true')\n",
  "test/promise.test.mjs": copyTest({
    call: "await fs.promises.cp('shop', target, { recursive: true })",
  }),
  "test/sync.test.mjs": copyTest({ call: "fs.cpSync('shop', target, { recursive: true })" }),
};
const LINKING_TESTS = ["test/installed.test.mjs", "test/linked.test.mjs", "test/pointer.test.mjs"];
const LOCKED_TEST = "test/locked.test.mjs";
const FOLDER_TESTS = [...LINKING_TESTS, "test/promise.test.mjs", "test/sync.test.mjs"];

describe.each(CORE_VERSIONS)("core tests that copy folders on the $name Node", ({ name, node }) => {
  const { workspace, runner, changed } = createCoreSession({ name: `core-copies-${name}`, node });
  const readableTests = ({ files }: { files: Record<string, string> }) =>
    changed({ files }).tests.filter((file) => file !== LOCKED_TEST);

  beforeAll(() => {
    workspace.reset();
    workspace.write({ files: { "runner.mjs": fs.readFileSync(RUNNER, "utf8"), ...FILES } });
    fs.symlinkSync("..", workspace.inside({ file: "linked/loop" }).filePath);
    fs.symlinkSync("first.txt", workspace.inside({ file: "pointer/current.txt" }).filePath);
    installBurstci({ workspace, packages: ["core"] });
    workspace.commit();
    runner({ mode: "all" });
  });

  test("a change to a file in a copied folder runs the tests that copied it", () => {
    expect(readableTests({ files: { "shop/shelf/cup.txt": "mug\n" } })).toEqual(FOLDER_TESTS);
  });

  test("a folder that holds a link to its parent is recorded", () => {
    expect(readableTests({ files: { "linked/pot.txt": "kettle\n" } })).toEqual(LINKING_TESTS);
  });

  test("a new file in a copied folder runs the tests that copied it", () => {
    expect(readableTests({ files: { "shop/shelf/pot.txt": "pot\n" } })).toEqual(FOLDER_TESTS);
  });

  test("a change to a copied file runs every test that copied it", () => {
    expect(readableTests({ files: { "shop/tea.txt": "leaf\n" } })).toEqual([
      "test/file.test.mjs",
      ...FOLDER_TESTS,
    ]);
  });

  test("a link in a copied folder that points elsewhere runs the test that copied it", () => {
    const link = workspace.inside({ file: "pointer/current.txt" }).filePath;
    fs.rmSync(link);
    fs.symlinkSync("second.txt", link);
    expect(changed({}).tests).toContain("test/pointer.test.mjs");
  });

  test.each([
    { file: "kitchen/node_modules/rack/index.js", name: "installed" },
    { file: "locked/key.txt", name: "locked" },
    { file: "util/types/new.txt", name: "builtin" },
    { file: "later/tea.txt", name: "missing" },
  ])("a change to $file runs the test that used its folder", ({ file, name: copied }) => {
    expect(changed({ files: { [file]: "changed\n" } }).tests).toContain(`test/${copied}.test.mjs`);
  });

  test("a change to another file runs only tests that copied links or packages", () => {
    const tests = readableTests({ files: { "notes.js": "changed\n" } });
    expect(tests.filter((file) => !LINKING_TESTS.includes(file))).toEqual([]);
  });
});
