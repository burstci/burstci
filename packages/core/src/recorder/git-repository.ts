import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RUNS_OTHER_PROGRAMS =
  /(?:^|\[\s*)(?:(?:alias|filter|include|includeif|difftool|mergetool|submodule)\b|(?:diff|merge)(?:\s+"|\.[^\n]+\.))|askpass|command|editor|external|fsmonitor|helper|hookspath|octopus|pager|program|receivepack|template|twohead|uploadpack|worktree|\bcmd\b|\bvcs\b|::/i;
const REWRITES_URLS = /insteadof/i;
const REMOTE_URL = /^\s*(?:url|pushurl)\s*=\s*(.+?)\s*$/gim;
const NETWORK_URL = /^(?:https?|ssh|git):\/\//;

export const enclosingRepository = ({ directory }: { directory: string }): { root?: string } => {
  if (fs.existsSync(path.join(directory, ".git"))) return { root: fs.realpathSync(directory) };
  const parent = path.dirname(directory);
  return parent === directory ? {} : enclosingRepository({ directory: parent });
};

export const isWithin = ({ filePath, root }: { filePath: string; root: string }): boolean =>
  filePath === root || filePath.startsWith(`${root}${path.sep}`);

export const realPathOf = ({ filePath }: { filePath: string }): string => {
  const parent = path.dirname(filePath);
  if (fs.existsSync(filePath)) return fs.realpathSync(filePath);
  return parent === filePath
    ? filePath
    : path.join(realPathOf({ filePath: parent }), path.basename(filePath));
};

const gitDirectoryOf = ({ directory }: { directory: string }): { gitDirectory?: string } => {
  const { root } = enclosingRepository({ directory });
  if (root !== undefined) return { gitDirectory: path.join(root, ".git") };
  return fs.existsSync(path.join(directory, "HEAD")) ? { gitDirectory: directory } : {};
};

const localPath = ({ url, from }: { url: string; from: string }): string =>
  url.startsWith("file://") ? fileURLToPath(url) : path.resolve(from, url);

export const mayRunOthers = ({ settings }: { settings: string }): boolean =>
  RUNS_OTHER_PROGRAMS.test(settings);

export const startsNothing = ({
  directory,
  root,
  seen = [],
}: {
  directory: string;
  root: string;
  seen?: string[];
}): boolean => {
  const { gitDirectory } = gitDirectoryOf({ directory });
  if (gitDirectory === undefined || seen.includes(gitDirectory)) return true;
  const hooks = path.join(gitDirectory, "hooks");
  const config = path.join(gitDirectory, "config");
  if (
    isWithin({ filePath: fs.realpathSync(gitDirectory), root }) ||
    !fs.statSync(gitDirectory).isDirectory() ||
    (fs.existsSync(hooks) && !fs.readdirSync(hooks).every((name) => name.endsWith(".sample")))
  )
    return false;
  const text = fs.existsSync(config) ? fs.readFileSync(config, "utf8") : "";
  return (
    !mayRunOthers({ settings: text }) &&
    !REWRITES_URLS.test(text) &&
    !text.includes(root) &&
    [...text.matchAll(REMOTE_URL)]
      .map(([, url]) => url)
      .filter((url) => !NETWORK_URL.test(url))
      .every((url) =>
        startsNothing({
          directory: localPath({ url, from: directory }),
          root,
          seen: [...seen, gitDirectory],
        }),
      )
  );
};
