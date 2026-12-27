import childProcess from "node:child_process";
import { z } from "zod";
import { pathValueSchema, toPathString } from "./entry-path";
import { gitAtStart } from "./git-command";
import { withRecorder } from "./node-options";
import { type CommandWriter, type Launch, recordCommand } from "./record-command";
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
const ORDINARY_SHELL = /^(?:(?:\/usr)?\/bin\/)?(?:ba|da|z)?sh$/;
const SHELL_METHODS = new Set<CommandMethod>(["exec", "execSync"]);

const isOptions = (value: CommandArgument): value is CommandOptions =>
  typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof URL);

export const childEnvironment = ({
  environment,
  writer,
  directory,
}: {
  environment: NodeJS.ProcessEnv;
  writer: Pick<Writer, "currentTests">;
  directory: string;
}): { environment: NodeJS.ProcessEnv } => {
  return {
    environment: {
      ...environment,
      NODE_OPTIONS: withRecorder({ nodeOptions: environment.NODE_OPTIONS ?? "" }).nodeOptions,
      BURSTCI_RECORDING_DIRECTORY: directory,
      BURSTCI_GIT_AT_START: gitAtStart().text,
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

const hasOrdinaryShell = ({ options }: { options?: CommandOptions }): boolean =>
  !options ||
  !("shell" in options) ||
  typeof options.shell !== "string" ||
  ORDINARY_SHELL.test(options.shell);

const optionsIndexOf = ({
  name,
  args,
}: {
  name: CommandMethod;
  args: ReadonlyArray<CommandArgument>;
}): { index: number } => {
  const declared = OPTIONS_POSITION[name];
  const second = args[POSITION_AFTER_COMMAND];
  const isEmpty = second === undefined || second === null;
  const argumentsGiven = Array.isArray(second) || (isEmpty && args.length > declared);
  return { index: argumentsGiven ? declared : POSITION_AFTER_COMMAND };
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
  directory,
  isRecording = () => true,
}: {
  writer: CommandWriter & Pick<Writer, "currentTests"> & Partial<Pick<Writer, "reportFailure">>;
  directory: string;
  isRecording?: () => boolean;
}) => {
  COMMAND_METHODS.forEach((name) => {
    const argumentsOf = ({ args }: { args: ReadonlyArray<CommandArgument> }) => {
      const { index } = optionsIndexOf({ name, args });
      const existing = args[index];
      const options = isOptions(existing) ? existing : undefined;
      return { index, options, environment: options?.env ?? process.env };
    };
    wrapMethod({
      report: writer.reportFailure,
      owner: childProcess,
      name,
      before: ({ args }) => {
        if (!isRecording()) return;
        const { index, options, environment } = argumentsOf({ args });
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
          environment,
          hasOrdinaryShell: hasOrdinaryShell({ options }),
        });
      },
      replaceArguments: ({ args }) => {
        if (!isRecording()) return { args };
        const { index, options, environment } = argumentsOf({ args });
        const child = childEnvironment({ environment, writer, directory });
        return withOptions({ args, index, options: { ...options, env: child.environment } });
      },
    });
  });
};
