import path from "node:path";
import { fileURLToPath } from "node:url";
import { isHarmlessSetting, namesRemote, readSettings } from "./git-settings";
import { existsSync, readdirSync, realpathSync, statSync } from "./original-fs";

const NETWORK_URL = /^https?:\/\//;
const OTHER_URL = /^[\w+.-]+:\/\/|^[^/]+:|::/;
const FILE_URL = /^file:\/\//;

export const isWithin = ({ filePath, root }: { filePath: string; root: string }): boolean =>
  filePath === root || filePath.startsWith(root.endsWith(path.sep) ? root : `${root}${path.sep}`);

const realPathOf = ({ filePath }: { filePath: string }): string => {
  if (existsSync(filePath)) return realpathSync(filePath);
  return path.join(realPathOf({ filePath: path.dirname(filePath) }), path.basename(filePath));
};

export const touches = ({ filePath, root }: { filePath: string; root: string }): boolean => {
  const realPath = realPathOf({ filePath });
  return isWithin({ filePath: realPath, root }) || isWithin({ filePath: root, root: realPath });
};

type Repository = { gitDirectory: string; top: string };

const nearestRepository = ({ directory }: { directory: string }): { found?: Repository } => {
  const nested = path.join(directory, ".git");
  if (existsSync(nested)) return { found: { gitDirectory: nested, top: directory } };
  if (["HEAD", "objects"].every((name) => existsSync(path.join(directory, name))))
    return { found: { gitDirectory: directory, top: directory } };
  const parent = path.dirname(directory);
  return parent === directory ? {} : nearestRepository({ directory: parent });
};

export const repositoryAt = ({ directory }: { directory: string }): { found?: Repository } =>
  nearestRepository({ directory: realPathOf({ filePath: directory }) });

export const locationsOf = ({ word, from }: { word: string; from: string[] }): string[] => {
  const paths = FILE_URL.test(word)
    ? [fileURLToPath(word)]
    : from.map((directory) => path.resolve(directory, word));
  return paths.flatMap((filePath) => [filePath, `${filePath}.git`]);
};

export const needsAnotherProgram = ({ url }: { url: string }): boolean =>
  OTHER_URL.test(url) && !NETWORK_URL.test(url) && !FILE_URL.test(url);

const isSelfContained = ({
  gitDirectory,
  root,
}: {
  gitDirectory: string;
  root: string;
}): boolean => {
  const hooks = path.join(gitDirectory, "hooks");
  const inside = ["", "config", "hooks", "objects"].map((name) => path.join(gitDirectory, name));
  return (
    statSync(gitDirectory).isDirectory() &&
    !inside.some((filePath) => touches({ filePath, root })) &&
    !existsSync(path.join(gitDirectory, "objects/info/alternates")) &&
    !(existsSync(hooks) && readdirSync(hooks).some((name) => !name.endsWith(".sample")))
  );
};

export const startsNothing = ({
  directory,
  root,
  reachesRemotes,
  seen = [],
}: {
  directory: string;
  root: string;
  reachesRemotes: boolean;
  seen?: string[];
}): boolean => {
  const { found } = repositoryAt({ directory });
  if (found === undefined || seen.includes(found.gitDirectory)) return true;
  const { gitDirectory, top } = found;
  if (touches({ filePath: top, root }) || !isSelfContained({ gitDirectory, root })) return false;
  const { settings, understood } = readSettings({ filePath: path.join(gitDirectory, "config") });
  const remotes = settings.filter(namesRemote).map(({ value }) => value);
  return (
    understood &&
    settings.every(isHarmlessSetting) &&
    !(reachesRemotes && remotes.some((url) => needsAnotherProgram({ url }))) &&
    remotes
      .filter((url) => !NETWORK_URL.test(url) && !needsAnotherProgram({ url }))
      .flatMap((url) => locationsOf({ word: url, from: [top] }))
      .every(
        (location) =>
          !touches({ filePath: location, root }) &&
          startsNothing({
            directory: location,
            root,
            reachesRemotes,
            seen: [...seen, gitDirectory],
          }),
      )
  );
};
