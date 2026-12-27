import fs from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { installBurstci } from "../../helpers/workspace";
import { RUNNER } from "./helpers/fixture";
import { FILES, TESTS, UNFOLLOWED_TESTS } from "./helpers/git-fixture";
import { CORE_VERSIONS, createCoreSession } from "./helpers/session";

describe.each(CORE_VERSIONS)("core tests that run git on the $name Node", ({ name, node }) => {
  const { workspace, runner, select, changed } = createCoreSession({
    name: `core-git-${name}`,
    node,
  });

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        ".gitignore": "node_modules/\n.burstci/\n",
        "runner.mjs": fs.readFileSync(RUNNER, "utf8"),
        ...FILES,
      },
    });
    ["tools/git", "tools/shell"].forEach((file) => {
      fs.chmodSync(workspace.inside({ file }).filePath, 0o755);
    });
    installBurstci({ workspace, packages: ["core"] });
    workspace.commit();
    runner({ mode: "all" });
  });

  test("a test that runs git only in repositories of its own is skipped", () => {
    expect(select().tests).toEqual(UNFOLLOWED_TESTS);
  });

  test("a change to a file such a test loaded still runs it", () => {
    expect(changed({ appended: { "src/nested.mjs": "globalThis.changed = 1\n" } }).tests).toEqual(
      [...UNFOLLOWED_TESTS, "test/nested.test.mjs"].sort(),
    );
  });

  test("settings of the user that name the repository run every test that uses git", () => {
    const home = `${workspace.directory}.home`;
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(
      `${home}/.gitconfig`,
      `[safe]\n\tdirectory = ${workspace.directory}\n[core]\n\thooksPath = ${workspace.directory}/hooks\n`,
    );
    runner({ mode: "all", environment: { HOME: home } });
    expect(select().tests).toEqual(TESTS);
  });
});
