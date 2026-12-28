import fs from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { installBurstci } from "../../helpers/workspace";
import { RUNNER } from "./helpers/fixture";
import { CORE_VERSIONS, createCoreSession } from "./helpers/session";

const GIT_TEST = `import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
if (process.env.LATER_SETTINGS) fs.writeFileSync(path.join(process.env.HOME, '.gitconfig'), '[core]\\n\\thooksPath = /hooks\\n')
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'burstci-git-'))
spawnSync('git', ['init', '-q'], { cwd })
spawnSync('git', ['status'], { cwd })
`;

describe.each(CORE_VERSIONS)("core git settings on the $name Node", ({ name, node }) => {
  const { workspace, runner, select } = createCoreSession({
    name: `core-git-settings-${name}`,
    node,
  });
  const home = `${workspace.directory.replace(/burstci/, "home")}`;
  const recordedWith = ({ environment }: { environment: Record<string, string> }) => {
    runner({ mode: "all", environment });
    return select().tests;
  };

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        ".gitignore": "node_modules/\n.burstci/\n",
        "runner.mjs": fs.readFileSync(RUNNER, "utf8"),
        "settings/gitconfig": "[user]\n\tname = shop\n",
        "test/git.test.mjs": GIT_TEST,
        "tools/git": `#!/bin/sh\nPATH=\${PATH#*:} exec git "$@"\n`,
      },
    });
    fs.chmodSync(workspace.inside({ file: "tools/git" }).filePath, 0o755);
    installBurstci({ workspace, packages: ["core"] });
    workspace.commit();
  });

  const useSettings = ({ text }: { text: string }) => {
    fs.rmSync(home, { recursive: true, force: true });
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(`${home}/.gitconfig`, text);
  };

  test("settings that trust the repository and include harmless files skip the test", () => {
    useSettings({
      text: `[safe]\n\tdirectory = ${workspace.directory}\n[alias]\n\tst = status\n[include]\n\tpath = more\n`,
    });
    expect(recordedWith({ environment: { HOME: home } })).toEqual([]);
  });

  test.each([
    { title: "name a hook in it", text: `[core]\n\thooksPath = ${workspace.directory}/hooks\n` },
    {
      title: "include a file in it",
      text: `[include]\n\tpath = "../${workspace.directory.split("/").at(-1)}/settings/gitconfig"\n`,
    },
  ])("settings of the user that $title run the test", ({ text }) => {
    useSettings({ text });
    expect(recordedWith({ environment: { HOME: home } })).toEqual(["test/git.test.mjs"]);
  });

  test("settings of the user that cannot be read run the test", () => {
    useSettings({ text: "" });
    fs.rmSync(`${home}/.gitconfig`);
    fs.mkdirSync(`${home}/.gitconfig`);
    expect(recordedWith({ environment: { HOME: home } })).toEqual(["test/git.test.mjs"]);
  });

  test.each<{ title: string; environment: Record<string, string> }>([
    { title: "settings that change later", environment: { HOME: home, LATER_SETTINGS: "1" } },
    { title: "a variable that moves the repository", environment: { GIT_NAMESPACE: "shop" } },
    {
      title: "a git kept in the repository",
      environment: { PATH: `${workspace.directory}/tools:${process.env.PATH}` },
    },
  ])("$title runs the test", ({ environment }) => {
    useSettings({ text: "" });
    expect(recordedWith({ environment })).toEqual(["test/git.test.mjs"]);
  });
});
