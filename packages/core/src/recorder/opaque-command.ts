import fs from "node:fs";
import path from "node:path";

const NODE_PROGRAMS = new Set(["node", "npx", "npm", "pnpm", "pnpx", "yarn", "tsx", "ts-node"]);
const ARGUMENT_ONLY_PROGRAMS = new Set([
  "cat",
  "cut",
  "echo",
  "false",
  "getconf",
  "grep",
  "head",
  "hostname",
  "nproc",
  "printf",
  "sort",
  "sysctl",
  "tail",
  "tr",
  "true",
  "uname",
  "uniq",
  "wc",
  "which",
]);
const NODE_SCRIPT = /\.[cm]?js$/;
const NODE_SHEBANG = /^#!.*\bnode\b/;
const SHELL_SEPARATOR = /&&|\|\||[;|&\n]/;
const ASSIGNMENT = /^\w+=/;
const SHEBANG_BYTES = 128;
const BROWSER_LAUNCHER = "/playwright-core/";
const STACK_DEPTH = 50;

const launchedByBrowserTool = (): boolean => {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = STACK_DEPTH;
  const stack = String(new Error().stack);
  Error.stackTraceLimit = limit;
  return stack.includes(BROWSER_LAUNCHER);
};

const programFile = ({ program, cwd }: { program: string; cwd: string }): { filePath?: string } => {
  if (program.includes("/")) return { filePath: path.resolve(cwd, program) };
  const directories = [
    path.join(cwd, "node_modules", ".bin"),
    ...String(process.env.PATH).split(path.delimiter),
  ];
  return {
    filePath: directories
      .map((directory) => path.join(directory, program))
      .find((filePath) => fs.existsSync(filePath)),
  };
};

const hasNodeShebang = ({ filePath }: { filePath?: string }): boolean => {
  if (filePath === undefined || fs.statSync(filePath, { throwIfNoEntry: false })?.isFile() !== true)
    return false;
  const descriptor = fs.openSync(filePath, "r");
  const head = Buffer.alloc(SHEBANG_BYTES);
  const length = fs.readSync(descriptor, head, 0, SHEBANG_BYTES, 0);
  fs.closeSync(descriptor);
  return NODE_SHEBANG.test(head.toString("utf8", 0, length));
};

const recordable = ({ program, cwd }: { program: string; cwd: string }): boolean =>
  program === process.execPath ||
  NODE_PROGRAMS.has(path.basename(program)) ||
  ARGUMENT_ONLY_PROGRAMS.has(path.basename(program)) ||
  NODE_SCRIPT.test(program) ||
  hasNodeShebang(programFile({ program, cwd }));

const shellPrograms = ({ command }: { command: string }): { programs: string[] } => ({
  programs: command
    .split(SHELL_SEPARATOR)
    .map((segment) =>
      segment
        .trim()
        .split(/\s+/)
        .find((word) => !ASSIGNMENT.test(word)),
    )
    .filter((program): program is string => program !== undefined && program !== ""),
});

export const isOpaqueCommand = ({
  file,
  args,
  cwd,
}: {
  file: string;
  args: ReadonlyArray<string>;
  cwd: string;
}): { opaque: boolean } => {
  const { programs } =
    args.length === 0 && /\s/.test(file) ? shellPrograms({ command: file }) : { programs: [file] };
  return {
    opaque: programs.some((program) => !recordable({ program, cwd })) && !launchedByBrowserTool(),
  };
};
