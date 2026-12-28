import fs from "node:fs";
import path from "node:path";
import { attempt, withCleanup } from "../failure";
import { callerStack } from "./caller-frame";
import { closeSync, existsSync, openSync, readSync, statSync } from "./original-fs";
import { SUBSTITUTED } from "./shell-command";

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
const SHEBANG_BYTES = 128;
const BROWSER_LAUNCHER = /[\\/]playwright-core[\\/]/;
const APPLICATION_LAUNCHER = /\bElectron\.launch\b|[\\/]server[\\/]electron[\\/]/;

export const launchedBrowser = (): boolean => {
  const { caller, stack } = callerStack();
  return BROWSER_LAUNCHER.test(caller) && !APPLICATION_LAUNCHER.test(stack);
};

export const programFile = ({
  program,
  cwd,
  searchPath,
}: {
  program: string;
  cwd: string;
  searchPath: string;
}): { filePath?: string } => {
  if (program.includes("/")) return { filePath: path.resolve(cwd, program) };
  return {
    filePath: searchPath
      .split(path.delimiter)
      .map((directory) => path.resolve(cwd, directory, program))
      .find((filePath) => existsSync(filePath)),
  };
};

const readHead = ({ filePath }: { filePath: string }): string => {
  const descriptor = openSync(filePath, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  return withCleanup({
    run: () => {
      const head = Buffer.alloc(SHEBANG_BYTES);
      const length = readSync(descriptor, head, 0, SHEBANG_BYTES, 0);
      return head.toString("utf8", 0, length);
    },
    cleanup: () => closeSync(descriptor),
  });
};

const hasNodeShebang = ({ filePath }: { filePath?: string }): boolean => {
  if (filePath === undefined) return false;
  const head = attempt({ run: () => readHead({ filePath }) });
  return head.kind === "succeeded" && NODE_SHEBANG.test(head.value);
};

const isArgumentOnly = ({ program }: { program: string }): boolean =>
  ARGUMENT_ONLY_PROGRAMS.has(path.basename(program));

const UNNAMED_FILES = /[*?[\]{}$`~]|^-[^-]*[rR]|^--(?:dereference-)?(?:recursive|files)/;

const isDirectory = ({ filePath }: { filePath: string }): boolean => {
  const found = attempt({ run: () => statSync(filePath, { throwIfNoEntry: false }) });
  return found.kind === "succeeded" && found.value?.isDirectory() === true;
};

export const readsOnlyNamedFiles = ({
  programs,
  parts,
  cwd,
}: {
  programs: ReadonlyArray<string>;
  parts: ReadonlyArray<string>;
  cwd: string;
}): boolean =>
  programs.length > 0 &&
  programs.every((program) => isArgumentOnly({ program })) &&
  !parts.some(
    (part) =>
      part.includes(SUBSTITUTED) ||
      UNNAMED_FILES.test(part) ||
      isDirectory({ filePath: path.resolve(cwd, part) }),
  );

const recordable = ({
  program,
  cwd,
  searchPath,
}: {
  program: string;
  cwd: string;
  searchPath: string;
}): boolean =>
  program === process.execPath ||
  NODE_PROGRAMS.has(path.basename(program)) ||
  isArgumentOnly({ program }) ||
  NODE_SCRIPT.test(program) ||
  hasNodeShebang(programFile({ program, cwd, searchPath }));

export const isOpaqueCommand = ({
  programs,
  cwd,
  searchPath,
}: {
  programs: ReadonlyArray<string>;
  cwd: string;
  searchPath: string;
}): { opaque: boolean } => ({
  opaque: programs.some((program) => !recordable({ program, cwd, searchPath })),
});
