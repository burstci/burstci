import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { attempt } from "../failure";
import { textHash } from "../text-hash";
import { isWithin } from "./git-repository";
import { isHarmlessSetting, namesRemote, readSettings, type Setting } from "./git-settings";
import { programFile } from "./opaque-command";
import { existsSync, readFileSync, realpathSync } from "./original-fs";

const VARIABLES_GIT_READS = /^(?:GIT_.*|HOME|XDG_CONFIG_HOME|GNUPGHOME|EDITOR|VISUAL|PAGER)$/;
const PLAIN_VARIABLE =
  /^GIT_(?:(?:AUTHOR|COMMITTER)_(?:NAME|EMAIL|DATE)|TERMINAL_PROMPT|OPTIONAL_LOCKS|MERGE_AUTOEDIT|CONFIG_(?:NOSYSTEM|COUNT))$/;
const SETTING_VARIABLE = /^GIT_CONFIG_(?:KEY|VALUE)_(\d+)$/;
const PROGRAM_VARIABLE = /^(?:GIT_(?:EDITOR|PAGER|ASKPASS)|EDITOR|VISUAL|PAGER)$/;
const PROGRAMS_THAT_DO_NOTHING = new Set(["", ":", "cat", "echo", "true"]);
const PROGRAMS_GIT_STARTS = ["git", "gpg", "ssh-keygen"];
const SYSTEM_SETTINGS = [
  "/etc/gitconfig",
  "/opt/homebrew/etc/gitconfig",
  "/usr/local/etc/gitconfig",
];
const RELOCATING_VARIABLE =
  /^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|NAMESPACE|PREFIX)$/;
const INCLUDED_FILE = /^\s*path\s*=\s*"?([^"\n]+?)"?\s*$/gm;
const TRUSTED_DIRECTORY = /^\s*directory\s*=.*$/gm;

export type StartedWith = z.infer<typeof startedWithSchema>;

export const startedWithSchema = z.object({
  root: z.string(),
  programs: z.array(z.string()),
  variables: z.record(z.string(), z.string()),
});

const gitVariables = ({ environment }: { environment: NodeJS.ProcessEnv }) =>
  Object.entries(environment).flatMap(([name, value]) =>
    value !== undefined && VARIABLES_GIT_READS.test(name) ? [{ name, value }] : [],
  );

const settingsFiles = ({ name, value }: { name: string; value: string }): string[] =>
  ({
    HOME: [path.join(value, ".gitconfig"), path.join(value, ".config/git/config")],
    XDG_CONFIG_HOME: [path.join(value, "git/config")],
    GIT_CONFIG_GLOBAL: [value],
    GIT_CONFIG_SYSTEM: [value],
  })[name] ?? [];

export const programsGitStarts = ({
  environment,
  cwd,
}: {
  environment: NodeJS.ProcessEnv;
  cwd: string;
}): { programs: string[] } => ({
  programs: PROGRAMS_GIT_STARTS.map((program) => {
    const { filePath } = programFile({ program, cwd, searchPath: environment.PATH ?? "" });
    return filePath === undefined ? "" : realpathSync(filePath);
  }),
});

const includedFiles = ({ text, from }: { text: string; from: string }): string[] =>
  [...text.matchAll(INCLUDED_FILE)].map(([, included]) =>
    path.resolve(path.dirname(from), included),
  );

const mentions = ({
  filePath,
  root,
  seen = [],
}: {
  filePath: string;
  root: string;
  seen?: string[];
}): boolean => {
  if (!existsSync(filePath) || seen.includes(filePath)) return false;
  const text = readFileSync(filePath, "utf8")
    .replace(TRUSTED_DIRECTORY, "")
    .replaceAll("~/", `${os.homedir()}/`);
  return (
    text.includes(root) ||
    isWithin({ filePath: realpathSync(filePath), root }) ||
    includedFiles({ text, from: filePath }).some((included) =>
      mentions({ filePath: included, root, seen: [...seen, filePath] }),
    )
  );
};

const mayMention = (input: { filePath: string; root: string }): boolean => {
  const checked = attempt({ run: () => mentions(input) });
  return checked.kind === "failed" || checked.value;
};

const stateOf = ({ name, value }: { name: string; value: string }): { hash: string } =>
  textHash({
    text: JSON.stringify([
      value,
      ...settingsFiles({ name, value }).map((filePath) =>
        existsSync(filePath) ? readFileSync(filePath, "utf8") : "",
      ),
    ]),
  });

const startedWith = ({ root: givenRoot }: { root: string }): { startedWith?: StartedWith } => {
  const root = realpathSync(givenRoot);
  const { programs } = programsGitStarts({ environment: process.env, cwd: process.cwd() });
  const isTrusted =
    !programs.some((filePath) => isWithin({ filePath, root })) &&
    !SYSTEM_SETTINGS.some((filePath) => mayMention({ filePath, root }));
  if (!isTrusted) return {};
  return {
    startedWith: {
      root,
      programs,
      variables: Object.fromEntries(
        gitVariables({ environment: process.env })
          .filter(({ name, value }) => !RELOCATING_VARIABLE.test(name) && !value.includes(root))
          .filter(
            (variable) =>
              !settingsFiles(variable).some((filePath) => mayMention({ filePath, root })),
          )
          .map((variable) => [variable.name, stateOf(variable).hash]),
      ),
    },
  };
};

export const gitEnvironment = ({
  root,
}: {
  root: string;
}): { environment: { BURSTCI_GIT_AT_START: string } } => ({
  environment: { BURSTCI_GIT_AT_START: JSON.stringify(startedWith({ root }).startedWith ?? null) },
});

export const isPlainSetting = ({ name, value }: Setting): boolean =>
  isHarmlessSetting({ name, value }) && !namesRemote({ name });

const holdsPlainSettings = ({ filePath, root }: { filePath: string; root: string }): boolean => {
  if (!existsSync(filePath)) return true;
  const { settings, understood } = readSettings({ filePath });
  return (
    understood &&
    settings.every(isPlainSetting) &&
    !isWithin({ filePath: realpathSync(filePath), root })
  );
};

const isPlain = ({
  name,
  value,
  environment,
  root,
}: {
  name: string;
  value: string;
  environment: NodeJS.ProcessEnv;
  root: string;
}): boolean => {
  const files = settingsFiles({ name, value });
  const position = SETTING_VARIABLE.exec(name)?.[1];
  return (
    PLAIN_VARIABLE.test(name) ||
    (position !== undefined &&
      isPlainSetting({
        name: `${environment[`GIT_CONFIG_KEY_${position}`]}`,
        value: `${environment[`GIT_CONFIG_VALUE_${position}`]}`,
      })) ||
    (PROGRAM_VARIABLE.test(name) && PROGRAMS_THAT_DO_NOTHING.has(value)) ||
    (files.length > 0 && files.every((filePath) => holdsPlainSettings({ filePath, root })))
  );
};

export const keepsGitApart = ({
  environment,
  startedWith: { root, variables },
}: {
  environment: NodeJS.ProcessEnv;
  startedWith: StartedWith;
}): boolean =>
  gitVariables({ environment }).every(
    ({ name, value }) =>
      variables[name] === stateOf({ name, value }).hash ||
      (!value.includes(root) && isPlain({ name, value, environment, root })),
  );
