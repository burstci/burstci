import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { attempt } from "../failure";
import { textHash } from "../text-hash";
import { isWithin } from "./git-repository";
import { isHarmlessSetting, namesRemote, readSettings } from "./git-settings";
import { programFile } from "./opaque-command";

const VARIABLES_GIT_READS = /^(?:GIT_.*|HOME|XDG_CONFIG_HOME|EDITOR|VISUAL|PAGER)$/;
const PLAIN_VARIABLE =
  /^GIT_(?:(?:AUTHOR|COMMITTER)_(?:NAME|EMAIL|DATE)|TERMINAL_PROMPT|OPTIONAL_LOCKS|MERGE_AUTOEDIT|CONFIG_(?:NOSYSTEM|COUNT))$/;
const SETTING_VARIABLE = /^GIT_CONFIG_(?:KEY|VALUE)_(\d+)$/;
const PROGRAM_VARIABLE = /^(?:GIT_(?:EDITOR|PAGER|ASKPASS)|EDITOR|VISUAL|PAGER)$/;
const PROGRAMS_THAT_DO_NOTHING = new Set(["", ":", "cat", "echo", "true"]);
const TRUSTED_DIRECTORY = /^\s*directory\s*=.*$/gm;

export type StartedWith = z.infer<typeof startedWithSchema>;

export const startedWithSchema = z.object({
  root: z.string(),
  program: z.string().optional(),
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

export const gitProgram = ({
  environment,
  cwd,
}: {
  environment: NodeJS.ProcessEnv;
  cwd: string;
}): { program?: string } => {
  const { filePath } = programFile({
    program: "git",
    cwd,
    searchPath: environment.PATH ?? "",
  });
  return filePath === undefined ? {} : { program: fs.realpathSync(filePath) };
};

const mentions = ({ filePath, root }: { filePath: string; root: string }): boolean => {
  const read = attempt({ run: () => fs.readFileSync(filePath, "utf8") });
  return (
    read.kind === "failed" ||
    read.value.replace(TRUSTED_DIRECTORY, "").replaceAll("~/", `${os.homedir()}/`).includes(root)
  );
};

const startedWith = ({ root }: { root: string }): { startedWith: StartedWith } => ({
  startedWith: {
    root: fs.realpathSync(root),
    program: gitProgram({ environment: process.env, cwd: process.cwd() }).program,
    variables: Object.fromEntries(
      gitVariables({ environment: process.env })
        .filter(({ value }) => !value.includes(root))
        .filter(
          (variable) =>
            !settingsFiles(variable)
              .filter((filePath) => fs.existsSync(filePath))
              .some((filePath) => mentions({ filePath, root })),
        )
        .map(({ name, value }) => [name, textHash({ text: value }).hash]),
    ),
  },
});

export const gitEnvironment = ({
  root,
}: {
  root: string;
}): { environment: { BURSTCI_GIT_AT_START: string } } => ({
  environment: { BURSTCI_GIT_AT_START: JSON.stringify(startedWith({ root }).startedWith) },
});

export const isPlainSetting = ({ name }: { name: string }): boolean =>
  isHarmlessSetting({ name }) && !namesRemote({ name });

const holdsPlainSettings = ({ filePath, root }: { filePath: string; root: string }): boolean => {
  if (!fs.existsSync(filePath)) return true;
  const { settings, understood } = readSettings({ filePath });
  return (
    understood &&
    settings.every(isPlainSetting) &&
    !isWithin({ filePath: fs.realpathSync(filePath), root })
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
      isPlainSetting({ name: `${environment[`GIT_CONFIG_KEY_${position}`]}` })) ||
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
      variables[name] === textHash({ text: value }).hash ||
      (!value.includes(root) && isPlain({ name, value, environment, root })),
  );
