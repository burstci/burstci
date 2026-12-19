import childProcess from "node:child_process";
import { z } from "zod";
import { pathValueSchema, toPathString } from "./entry-path";
import { type Launch, recordCommand } from "./record-command";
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
const SHELL_METHODS = new Set<CommandMethod>(["exec", "execSync"]);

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

const launchOf = ({
  name,
  options,
}: {
  name: CommandMethod;
  options?: CommandOptions;
}): { launch: Launch } => {
  if (name === "fork") return { launch: "fork" };
  const shell = SHELL_METHODS.has(name) || Boolean(options && "shell" in options && options.shell);
  return { launch: shell ? "shell" : "file" };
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
          launch: launchOf({ name, options }).launch,
          file: pathValueSchema.safeParse(command).data,
          args: commandArguments,
          cwd: toPathString({ value: options?.cwd }).text ?? process.cwd(),
          environment: options?.env,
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
