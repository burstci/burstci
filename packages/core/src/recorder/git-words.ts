import { needsAnotherProgram } from "./git-repository";
import { isHarmlessSetting } from "./git-settings";
import { SUBSTITUTED } from "./shell-command";

const COMMON_FLAGS =
  "-- --no-gpg-sign -0 -1 -a -A -am -b -B -d -D -f -F -i -l -m -M -n -o -p -q -qm -r -rf -t -v -vv -w -z";
const FLAGS_OF_COMMAND: Record<string, string> = {
  add: "-u",
  branch: "-u",
  "cat-file": "-e -s",
  checkout: "",
  clone: "",
  commit: "-s",
  config: "",
  describe: "",
  diff: "-s",
  fetch: "",
  init: "",
  log: "-s",
  "ls-files": "-c -s",
  "ls-remote": "",
  "ls-tree": "",
  merge: "",
  "merge-base": "",
  mv: "",
  pull: "",
  push: "-u",
  remote: "",
  reset: "",
  "rev-list": "",
  "rev-parse": "",
  rm: "",
  show: "-s",
  "show-ref": "",
  status: "-s -sb -u -uno",
  switch: "-c",
  "symbolic-ref": "",
  tag: "",
};
const LONG_OPTIONS = new Set(
  `abbrev abbrev-commit abbrev-ref absolute-git-dir add all allow-empty allow-empty-message
    allow-unrelated-histories always amend annotate author auto autostash bare branch cached
    commit contains count create date deepen delete depth detach diff-filter dirty dry-run
    exact-match exclude-standard exit-code ff ff-only first-parent fixed-strings follow force
    force-with-lease format full-history get get-all get-regexp git-common-dir git-dir
    grep hard heads ignored initial-branch intent-to-add is-ancestor is-bare-repository
    is-inside-git-dir is-inside-work-tree is-shallow-repository left-right list local long match
    max-count merge-base merged message mirror mixed name-only name-status not numstat
    object-format oneline ordered origin orphan others parents patch path-format points-to
    porcelain pretty prune quiet raw rebase refs relative renames reverse root shallow-since
    short shortstat show-cdup show-current show-prefix show-toplevel signoff single-branch skip
    soft sort squash stage staged stat symbolic symbolic-full-name symref tag tags topo-order
    track unified unmerged unset unset-all unshallow until untracked untracked-files update
    verbose verify`.split(/\s+/),
);
const LONG_OPTION = /^--(?:no-)?([\w-]+)(?:=|$)/;
const COUNT = /^(?:-[nU]?)?\d+$/;
const SUBCOMMAND_OF_CONFIG = /^(?:get|list|set|unset)$/;
const COMMANDS_THAT_REACH_REMOTES = new Set(["clone", "fetch", "ls-remote", "pull", "push"]);
const REMOTE_THAT_REACHES = /^(?:prune|show|update)$/;
const REMOTE_URL = /:\/\/|::|@.*:/;
const REDIRECTION = /^(?:\d+|&)?[<>]/;
const HARMLESS_REDIRECTION = /^(?:\d|&)?>(?:&\d|\/dev\/null)$/;
const TEXT_A_SHELL_COMPUTES = /[$`]|^~|(?:^\/|\.\.).*[*?[{]/;

export const reachesRemotes = ({ words: [name, ...words] }: { words: string[] }): boolean =>
  COMMANDS_THAT_REACH_REMOTES.has(name) ||
  (name === "remote" && words.some((word) => REMOTE_THAT_REACHES.test(word)));

const isKnownFlag = ({ word, name }: { word: string; name: string }): boolean =>
  COUNT.test(word) ||
  `${COMMON_FLAGS} ${FLAGS_OF_COMMAND[name]}`.split(" ").includes(word) ||
  LONG_OPTIONS.has(LONG_OPTION.exec(word)?.[1] ?? "");

export const isHarmlessCommand = ({ words: [name, ...words] }: { words: string[] }): boolean => {
  const plain = words.filter((word) => !word.startsWith("-") && !COUNT.test(word));
  const [setting, value = ""] = plain.filter((word) => !SUBCOMMAND_OF_CONFIG.test(word));
  const remotes =
    name === "clone"
      ? plain
      : [...plain.slice(0, 1), ...plain.filter((word) => REMOTE_URL.test(word))];
  return (
    Object.hasOwn(FLAGS_OF_COMMAND, name) &&
    words.every((word) => !word.startsWith("-") || isKnownFlag({ word, name })) &&
    !(name === "config" && setting !== undefined && !isHarmlessSetting({ name: setting, value })) &&
    !(
      reachesRemotes({ words: [name, ...words] }) &&
      remotes.some((url) => needsAnotherProgram({ url }))
    )
  );
};

export const mayBeComputed = ({ word }: { word: string }): boolean =>
  word.includes(SUBSTITUTED) || TEXT_A_SHELL_COMPUTES.test(word);

export const redirects = ({ word }: { word: string }): boolean =>
  REDIRECTION.test(word) && !HARMLESS_REDIRECTION.test(word);
