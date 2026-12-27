import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { coreEnvironment } from "../environment";
import { attempt } from "../failure";
import {
  enclosingRepository,
  isWithin,
  mayRunOthers,
  realPathOf,
  startsNothing,
} from "./git-repository";
import { readsOnlyNamedFiles } from "./opaque-command";
import { SUBSTITUTED } from "./shell-command";

const FOLLOWED_COMMANDS = new Set([
  "add",
  "branch",
  "cat-file",
  "checkout",
  "clone",
  "commit",
  "config",
  "describe",
  "diff",
  "fetch",
  "init",
  "log",
  "ls-files",
  "ls-remote",
  "ls-tree",
  "merge",
  "merge-base",
  "mv",
  "pull",
  "push",
  "remote",
  "reset",
  "rev-list",
  "rev-parse",
  "rm",
  "show",
  "show-ref",
  "status",
  "switch",
  "symbolic-ref",
  "tag",
]);
const UNFOLLOWED_WORDS =
  /^--(?:upload-pack|receive-pack|exec|template|config|config-env|ext-diff|textconv|filters|separate-git-dir|reference|recurse-submodules|strategy|edit)\b|^ext::|[$`~]|^\d*<|^-[a-z]*[ce](?:$|\W)/;
const CHOSEN_STRATEGY = /^-s/;
const MERGING_COMMANDS = new Set(["merge", "pull"]);
const PLAIN_VARIABLES =
  /^GIT_(?:(?:AUTHOR|COMMITTER)_(?:NAME|EMAIL|DATE)|TERMINAL_PROMPT|OPTIONAL_LOCKS|CONFIG_(?:NOSYSTEM|GLOBAL|SYSTEM|COUNT|KEY_\d+|VALUE_\d+)|SSL_\w+|DEFAULT_HASH|CEILING_DIRECTORIES|MERGE_AUTOEDIT|EDITOR|PAGER|ASKPASS)$/;
const VARIABLES_GIT_READS = /^(?:GIT_.*|HOME|XDG_CONFIG_HOME|EDITOR|VISUAL|PAGER)$/;

const { BURSTCI_REPOSITORY_ROOT: inheritedRoot } = coreEnvironment.read().values;

export const repositoryRoot =
  inheritedRoot ?? enclosingRepository({ directory: process.cwd() }).root;

const keepsToItself = ({
  environment,
  root,
}: {
  environment: NodeJS.ProcessEnv;
  root: string;
}): boolean =>
  Object.entries(environment)
    .filter(([name]) => VARIABLES_GIT_READS.test(name))
    .every(
      ([name, value = ""]) =>
        !value.includes(root) &&
        (!name.startsWith("GIT_") || PLAIN_VARIABLES.test(name)) &&
        !(name.startsWith("GIT_CONFIG_KEY_") && mayRunOthers({ settings: value })),
    );

const pathIn = ({ word, cwd }: { word: string; cwd: string }): string =>
  realPathOf({
    filePath: path.resolve(cwd, word.replace(/^--?[\w-]+=/, "").replace(/^file:\/\//, "")),
  });

const isFollowed = ({
  words: [program, name, ...words],
  programFileOf,
  cwd,
  root,
}: {
  words: string[];
  programFileOf: (program: string) => { filePath?: string };
  cwd: string;
  root: string;
}): boolean => {
  const { filePath: programFile = root } = programFileOf(program);
  const paths = [cwd, programFile, ...words].map((word) => pathIn({ word, cwd }));
  return (
    path.basename(programFile) === "git" &&
    !isWithin({ filePath: programFile, root: realPathOf({ filePath: os.tmpdir() }) }) &&
    FOLLOWED_COMMANDS.has(name) &&
    !words.some(
      (word) => UNFOLLOWED_WORDS.test(word) || word.includes(SUBSTITUTED) || word.includes(root),
    ) &&
    !(MERGING_COMMANDS.has(name) && words.some((word) => CHOSEN_STRATEGY.test(word))) &&
    !paths.some((filePath) => isWithin({ filePath, root })) &&
    paths
      .filter((filePath) => fs.statSync(filePath, { throwIfNoEntry: false })?.isDirectory())
      .every((directory) => startsNothing({ directory, root }))
  );
};

export const isGitElsewhere = ({
  commands,
  programFileOf,
  cwd,
  environment,
}: {
  commands: string[][];
  programFileOf: (program: string) => { filePath?: string };
  cwd: string;
  environment: NodeJS.ProcessEnv;
}): boolean => {
  const checked = attempt({
    run: () =>
      repositoryRoot !== undefined &&
      commands.length > 0 &&
      keepsToItself({ environment, root: repositoryRoot }) &&
      commands.every(
        (words) =>
          isFollowed({ words, programFileOf, cwd, root: repositoryRoot }) ||
          readsOnlyNamedFiles({ programs: words.slice(0, 1), parts: words, cwd }),
      ),
  });
  return checked.kind === "succeeded" && checked.value;
};
