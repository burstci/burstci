import fs from "node:fs";
import path from "node:path";
import { UNRECORDED_SUBPROCESS } from "../record";
import { type PathValue, toPathString } from "./entry-path";
import { isOpaqueCommand, launchedBrowser, readsOnlyNamedFiles } from "./opaque-command";
import { programOf, shellCommands } from "./shell-command";
import type { Writer } from "./writer";

export type CommandWriter = {
  record: (input: { kind: "command" | "exists" | "read"; value: PathValue }) => void;
  silently: Writer["silently"];
};

export type Launch = "fork" | "shell" | "file";

const MAXIMUM_ARGUMENT_LENGTH = 4096;
const COMMAND_WORDS = 6;
const COMMAND_LENGTH = 300;

const isText = (value?: string): value is string => value !== undefined;

type LaunchedCommand = (input: { file: PathValue; text?: string; args: ReadonlyArray<string> }) => {
  parts: PathValue[];
  programs: string[];
};

const LAUNCHED_COMMANDS: Record<Launch, LaunchedCommand> = {
  fork: ({ file, args }) => ({ parts: [file, ...args], programs: [process.execPath] }),
  shell: ({ file, text, args }) => {
    const { commands } = shellCommands({ command: [text, ...args].filter(isText).join(" ") });
    return {
      parts: [file, ...commands.flat()],
      programs: commands.map((words) => programOf({ words }).program).filter(isText),
    };
  },
  file: ({ file, text, args }) => ({ parts: [file, ...args], programs: [text].filter(isText) }),
};

export const recordCommand = ({
  writer,
  launch,
  file,
  args,
  cwd,
  environment,
}: {
  writer: CommandWriter;
  launch: Launch;
  file: PathValue;
  args: ReadonlyArray<string>;
  cwd: string;
  environment?: NodeJS.ProcessEnv | null;
}) => {
  const { parts, programs } = LAUNCHED_COMMANDS[launch]({
    file,
    text: toPathString({ value: file }).text,
    args,
  });
  const { namesItsFiles } = writer.silently({
    run: () => ({
      namesItsFiles: readsOnlyNamedFiles({
        programs,
        parts: parts.map((part) => toPathString({ value: part }).text).filter(isText),
        cwd,
      }),
    }),
  });
  const isUnfollowed = !namesItsFiles && !launchedBrowser();
  if (isUnfollowed)
    writer.record({
      kind: "command",
      value: parts.slice(0, COMMAND_WORDS).join(" ").slice(0, COMMAND_LENGTH),
    });
  parts
    .filter(
      (part): part is string =>
        typeof part === "string" && part.length <= MAXIMUM_ARGUMENT_LENGTH && !part.startsWith("-"),
    )
    .map((part) => path.resolve(cwd, part.replace(/^['"]|['"]$/g, "")))
    .filter((filePath) => fs.existsSync(filePath))
    .forEach((filePath) => {
      writer.record({ kind: "read", value: filePath });
    });
  writer.record({ kind: "exists", value: path.resolve(cwd) });
  const { opaque } = writer.silently({
    run: () =>
      isOpaqueCommand({ programs, cwd, searchPath: (environment ?? process.env).PATH ?? "" }),
  });
  if (isUnfollowed && opaque) writer.record({ kind: "command", value: UNRECORDED_SUBPROCESS });
};
