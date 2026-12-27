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
  ".gitignore": "node_modules/\n.burstci/\n",
  "notes.js": "notes\n",
  "shop/tea.txt": "tea\n",
  "shop/shelf/cup.txt": "cup\n",
  "linked/pot.txt": "pot\n",
  "test/file.test.mjs": copyTest({ call: "fs.cpSync('shop/tea.txt', target)" }),
  "test/linked.test.mjs": copyTest({
    call: "fs.cpSync('linked', target, { recursive: true })",
  }),
  "test/promise.test.mjs": copyTest({
    call: "await fs.promises.cp('shop', target, { recursive: true })",
  }),
  "test/sync.test.mjs": copyTest({ call: "fs.cpSync('shop', target, { recursive: true })" }),
};
const LINK_TEST = "test/linked.test.mjs";
const FOLDER_TESTS = [LINK_TEST, "test/promise.test.mjs", "test/sync.test.mjs"];

describe.each(CORE_VERSIONS)("core tests that copy folders on the $name Node", ({ name, node }) => {
  const { workspace, runner, changed } = createCoreSession({ name: `core-copies-${name}`, node });

  beforeAll(() => {
    workspace.reset();
    workspace.write({ files: { "runner.mjs": fs.readFileSync(RUNNER, "utf8"), ...FILES } });
    fs.symlinkSync("..", workspace.inside({ file: "linked/loop" }).filePath);
    installBurstci({ workspace, packages: ["core"] });
    workspace.commit();
    runner({ mode: "all" });
  });

  test("a change to a file in a copied folder runs the tests that copied it", () => {
    expect(changed({ files: { "shop/shelf/cup.txt": "mug\n" } }).tests).toEqual(FOLDER_TESTS);
  });

  test("a folder that holds a link to its parent is recorded", () => {
    expect(changed({ files: { "linked/pot.txt": "kettle\n" } }).tests).toEqual([LINK_TEST]);
  });

  test("a new file in a copied folder runs the tests that copied it", () => {
    expect(changed({ files: { "shop/shelf/pot.txt": "pot\n" } }).tests).toEqual(FOLDER_TESTS);
  });

  test("a change to a copied file runs every test that copied it", () => {
    expect(changed({ files: { "shop/tea.txt": "leaf\n" } }).tests).toEqual([
      "test/file.test.mjs",
      ...FOLDER_TESTS,
    ]);
  });

  test("a change to another file runs only the test that copied a link to it", () => {
    expect(changed({ files: { "notes.js": "changed\n" } }).tests).toEqual(["test/linked.test.mjs"]);
  });
});
