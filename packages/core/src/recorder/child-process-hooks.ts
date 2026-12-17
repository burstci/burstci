import childProcess from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { UNRECORDED_SUBPROCESS } from "../record";
import { type PathValue, pathValueSchema, toPathString } from "./entry-path";
import { isOpaqueCommand } from "./opaque-command";
import { type ArgumentList, type MethodName, wrapMethod } from "./wrap-function";
import type { Writer } from "./writer";

const commandArgumentsSchema = z.array(z.string());

const POSITION_AFTER_ARGUMENTS = 2;
const POSITION_AFTER_COMMAND = 1;
const COMMAND_METHODS = [
  "spawn",
  "spawnSync",
  "execFile",
  "execFileSync",
  "fork",
  "exec",
  "execSync",
] as const satisfies ReadonlyArray<MethodName<typeof childProcess>>;

type CommandMethod = (typeof COMMAND_METHODS)[number];
type CommandArgument = ArgumentList<(typeof childProcess)[CommandMethod]>[number];
type CommandOptions = Exclude<
  Extract<CommandArgument, object>,
  ReadonlyArray<string> | ((...args: never[]) => void) | URL
>;

const OPTIONS_POSITION: Record<CommandMethod, number> = {
  spawn: POSITION_AFTER_ARGUMENTS,
  spawnSync: POSITION_AFTER_ARGUMENTS,
  execFile: POSITION_AFTER_ARGUMENTS,
  execFileSync: POSITION_AFTER_ARGUMENTS,
  fork: POSITION_AFTER_ARGUMENTS,
  exec: POSITION_AFTER_COMMAND,
  execSync: POSITION_AFTER_COMMAND,
};
const MAXIMUM_ARGUMENT_LENGTH = 4096;
const COMMAND_WORDS = 6;
const COMMAND_LENGTH = 300;

const isOptions = (value: CommandArgument): value is CommandOptions =>
  typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof URL);

export const childEnvironment = ({
  environment,
  recorderPath,
  writer,
  directory,
}: {
  environment?: NodeJS.ProcessEnv;
  recorderPath: string;
  writer: Writer;
  directory: string;
}): { environment: NodeJS.ProcessEnv } => {
  const base = environment ?? process.env;
  const nodeOptions = base.NODE_OPTIONS ?? "";
  return {
    environment: {
      ...base,
      NODE_OPTIONS: nodeOptions.includes(recorderPath)
        ? nodeOptions
        : `${nodeOptions} --import=${recorderPath}`.trim(),
      BURSTCI_RECORDING_DIRECTORY: directory,
      BURSTCI_CURRENT_TESTS: writer.currentTests().join("\n"),
    },
  };
};

const commandParts = ({
  file,
  args,
}: {
  file: PathValue;
  args: ReadonlyArray<string>;
}): { parts: PathValue[] } => ({
  parts:
    typeof file === "string" && /\s/.test(file) && args.length === 0
      ? [file, ...file.split(/\s+/)]
      : [file, ...args],
});

const recordCommand = ({
  writer,
  file,
  args,
  options,
}: {
  writer: Writer;
  file: PathValue;
  args: ReadonlyArray<string>;
  options?: CommandOptions;
}) => {
  const cwd = toPathString({ value: options?.cwd }).text ?? process.cwd();
  const { parts } = commandParts({ file, args });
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
  const program = String(toPathString({ value: file }).text);
  const { opaque } = writer.silently({ run: () => isOpaqueCommand({ file: program, args, cwd }) });
  if (opaque) writer.record({ kind: "command", value: UNRECORDED_SUBPROCESS });
};

const optionsIndexOf = ({
  name,
  args,
}: {
  name: CommandMethod;
  args: ReadonlyArray<CommandArgument>;
}): { index: number } => {
  const declared = OPTIONS_POSITION[name];
  const argumentsOmitted =
    declared === POSITION_AFTER_ARGUMENTS && !Array.isArray(args[POSITION_AFTER_COMMAND]);
  return { index: argumentsOmitted ? POSITION_AFTER_COMMAND : declared };
};

const withOptions = ({
  args,
  index,
  options,
}: {
  args: ReadonlyArray<CommandArgument>;
  index: number;
  options: CommandOptions;
}): { args: ReadonlyArray<CommandArgument> } => {
  const before = Array.from({ length: index }, (_, position) => args[position]);
  const existing = args[index];
  if (typeof existing === "function") return { args: [...before, options, ...args.slice(index)] };
  return { args: [...before, options, ...args.slice(index + 1)] };
};

export const installChildProcessHooks = ({
  writer,
  recorderPath,
  directory,
}: {
  writer: Writer;
  recorderPath: string;
  directory: string;
}) => {
  COMMAND_METHODS.forEach((name) => {
    const argumentsOf = ({ args }: { args: ReadonlyArray<CommandArgument> }) => {
      const { index } = optionsIndexOf({ name, args });
      const existing = args[index];
      return { index, options: isOptions(existing) ? existing : undefined };
    };
    wrapMethod({
      report: writer.reportFailure,
      owner: childProcess,
      name,
      before: ({ args }) => {
        const { index, options } = argumentsOf({ args });
        const [command, maybeArguments] = args;
        const commandArguments =
          index === POSITION_AFTER_ARGUMENTS
            ? commandArgumentsSchema.catch([]).parse(maybeArguments)
            : [];
        recordCommand({
          writer,
          file: pathValueSchema.safeParse(command).data,
          args: commandArguments,
          options,
        });
      },
      replaceArguments: ({ args }) => {
        const { index, options } = argumentsOf({ args });
        const { environment } = childEnvironment({
          environment: options?.env,
          recorderPath,
          writer,
          directory,
        });
        return withOptions({ args, index, options: { ...options, env: environment } });
      },
    });
  });
};
