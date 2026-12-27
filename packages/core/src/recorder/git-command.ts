import fs from "node:fs";
import path from "node:path";
import { coreEnvironment } from "../environment";
import { attempt } from "../failure";
import { parseJson } from "../parse-json";
import {
  gitProgram,
  isPlainSetting,
  keepsGitApart,
  type StartedWith,
  startedWithSchema,
} from "./git-environment";
import { locationsOf, repositoryAt, startsNothing, touches } from "./git-repository";
import { isHarmlessCommand, mayBeComputed, reachesRemotes, redirects } from "./git-words";
import { readsOnlyNamedFiles } from "./opaque-command";

export const gitAtStart = (): { text: string } => ({
  text: coreEnvironment.read().values.BURSTCI_GIT_AT_START ?? "",
});

type GitCommand = { words: string[]; cwd: string; understood: boolean };

const withoutLeadingOptions = ({ words, cwd, understood }: GitCommand): GitCommand => {
  const [option, value = "", ...rest] = words;
  if (option === "-C")
    return withoutLeadingOptions({ words: rest, cwd: path.resolve(cwd, value), understood });
  if (option !== "-c") return { words, cwd, understood };
  const isPlain = isPlainSetting({ name: value.replace(/=.*/s, "") });
  return withoutLeadingOptions({ words: rest, cwd, understood: understood && isPlain });
};

const isFollowed = ({
  words: [program, ...given],
  cwd: startingDirectory,
  root,
}: {
  words: string[];
  cwd: string;
  root: string;
}): boolean => {
  const { words, cwd, understood } = withoutLeadingOptions({
    words: given,
    cwd: startingDirectory,
    understood: true,
  });
  const top = repositoryAt({ directory: cwd }).found?.top ?? cwd;
  const locations = words
    .slice(1)
    .map((word) => word.replace(/^--[\w-]+=/, ""))
    .flatMap((word) => locationsOf({ word, from: [cwd, top] }));
  return (
    program === "git" &&
    understood &&
    isHarmlessCommand({ words }) &&
    !words.some((word) => word.includes(root)) &&
    ![cwd, ...locations].some((filePath) => touches({ filePath, root })) &&
    [cwd, ...locations.filter((filePath) => fs.existsSync(filePath))].every((directory) =>
      startsNothing({ directory, root, reachesRemotes: reachesRemotes({ words }) }),
    )
  );
};

const isApart = ({
  commands,
  throughShell,
  cwd,
  environment,
  startedWith,
}: {
  commands: string[][];
  throughShell: boolean;
  cwd: string;
  environment: NodeJS.ProcessEnv;
  startedWith: StartedWith;
}): boolean => {
  const { root, program } = startedWith;
  return (
    commands.length > 0 &&
    program !== undefined &&
    gitProgram({ environment, cwd }).program === program &&
    keepsGitApart({ environment, startedWith }) &&
    !(
      throughShell && commands.flat().some((word) => mayBeComputed({ word }) || redirects({ word }))
    ) &&
    commands.every(
      (words) =>
        isFollowed({ words, cwd, root }) ||
        readsOnlyNamedFiles({ programs: words.slice(0, 1), parts: words, cwd }),
    )
  );
};

export const isGitElsewhere = ({
  hasOrdinaryShell,
  ...launched
}: {
  commands: string[][];
  throughShell: boolean;
  hasOrdinaryShell: boolean;
  cwd: string;
  environment: NodeJS.ProcessEnv;
}): boolean => {
  const { value: atStart } = parseJson({ text: gitAtStart().text, schema: startedWithSchema });
  if (atStart === undefined || !hasOrdinaryShell) return false;
  const checked = attempt({ run: () => isApart({ ...launched, startedWith: atStart }) });
  return checked.kind === "succeeded" && checked.value;
};
