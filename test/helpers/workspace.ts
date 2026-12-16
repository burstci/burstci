import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";

export const REPOSITORY = fileURLToPath(new URL("../..", import.meta.url));
const OLDEST_NODE = "22.12.0";
const COLOR_CODE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
const OUTPUT_LIMIT = 256 * 1024 * 1024;
const COMMITTER = ["-c", "user.email=integration@burstci.invalid", "-c", "user.name=integration"];

export type NodeVersion = "oldest" | "current";
type Environment = Record<string, string | undefined>;

const oldestNodeDirectory = (): { directory: string } => ({
  directory:
    process.env.BURSTCI_OLDEST_NODE_BIN ??
    path.join(
      execFileSync("mise", ["where", `node@${OLDEST_NODE}`], { encoding: "utf8" }).trim(),
      "bin",
    ),
});

const baseEnvironment = ({ node }: { node: NodeVersion }): { environment: Environment } => {
  const inherited = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith("GITHUB_")),
  );
  if (node === "current") return { environment: inherited };
  const { directory } = oldestNodeDirectory();
  return {
    environment: { ...inherited, PATH: `${directory}${path.delimiter}${process.env.PATH}` },
  };
};

const definedEntries = ({ environment }: { environment: Environment }) => ({
  environment: Object.fromEntries(
    Object.entries(environment).filter(([, value]) => value !== undefined),
  ),
});

export const createWorkspace = ({ name, node }: { name: string; node: NodeVersion }) => {
  const directory = path.join(os.tmpdir(), `burstci-integration-${name}`);
  const inside = ({ file }: { file: string }) => ({ filePath: path.resolve(directory, file) });

  const reset = () => {
    fs.rmSync(directory, { recursive: true, force: true });
    fs.mkdirSync(directory, { recursive: true });
  };

  const write = ({ files }: { files: Record<string, string> }) => {
    Object.entries(files).forEach(([file, content]) => {
      const { filePath } = inside({ file });
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, content);
    });
  };

  const append = ({ file, content }: { file: string; content: string }) => {
    fs.appendFileSync(inside({ file }).filePath, content);
  };

  const read = ({ file }: { file: string }) => ({
    text: fs.readFileSync(inside({ file }).filePath, "utf8"),
  });

  const remove = ({ file }: { file: string }) => {
    fs.rmSync(inside({ file }).filePath, { recursive: true, force: true });
  };

  const run = ({
    command,
    args = [],
    environment = {},
  }: {
    command: string;
    args?: string[];
    environment?: Environment;
  }) => {
    const { stdout, stderr, status } = spawnSync(command, args, {
      cwd: directory,
      encoding: "utf8",
      maxBuffer: OUTPUT_LIMIT,
      env: definedEntries({
        environment: { ...baseEnvironment({ node }).environment, ...environment },
      }).environment,
    });
    return { output: `${stdout}${stderr}`.replace(COLOR_CODE, ""), status };
  };

  const succeed = ({ command, args = [] }: { command: string; args?: string[] }) => {
    const { output, status } = run({ command, args });
    expect(status, `${command} ${args.join(" ")}\n${output}`).toBe(0);
    return { output };
  };

  const git = ({ args }: { args: string[] }) =>
    succeed({ command: "git", args: [...COMMITTER, ...args] });

  const commit = () => {
    git({ args: ["init", "-q"] });
    git({ args: ["add", "-A"] });
    git({ args: ["commit", "-qm", "fixture"] });
  };

  return { directory, inside, reset, write, append, read, remove, run, succeed, git, commit };
};

export type Workspace = ReturnType<typeof createWorkspace>;

export const installBurstci = ({
  workspace,
  packages,
  manager = "npm",
}: {
  workspace: Workspace;
  packages: string[];
  manager?: "npm" | "pnpm";
}) => {
  const packs =
    manager === "pnpm"
      ? path.join(workspace.directory, ".packs")
      : fs.mkdtempSync(path.join(os.tmpdir(), "burstci-packs-"));
  fs.mkdirSync(packs, { recursive: true });
  packages.forEach((packageName) => {
    execFileSync("pnpm", ["pack", "--pack-destination", packs], {
      cwd: path.join(REPOSITORY, "packages", packageName),
      stdio: "ignore",
    });
  });
  const tarballs = fs.readdirSync(packs).map((name) => path.join(packs, name));
  if (manager === "pnpm")
    workspace.succeed({ command: "pnpm", args: ["add", "--save-dev", ...tarballs] });
  else workspace.succeed({ command: "npm", args: ["install", "--save-dev", ...tarballs] });
  if (manager === "npm") fs.rmSync(packs, { recursive: true, force: true });
};

export const ranTests = ({
  output,
  pattern = /^ran: (.*)$/gm,
}: {
  output: string;
  pattern?: RegExp;
}) => ({
  tests: [...new Set([...output.matchAll(pattern)].map((match) => match[1]))].sort(),
});

export const burstciLine = ({ output, label }: { output: string; label: string }) => ({
  line: output.split("\n").find((line) => line.startsWith(`burstci ${label}:`)) ?? "",
});
