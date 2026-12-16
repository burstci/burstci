import { execFileSync } from "node:child_process";

const STORE_PREFIX = ".burstci/";

const runGit = ({
  cwd,
  args,
  input,
}: {
  cwd: string;
  args: string[];
  input?: string;
}): { output: string } => ({
  output: execFileSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    maxBuffer: 1 << 30,
    input,
    stdio: ["pipe", "pipe", "ignore"],
  }),
});

export const repositoryRoot = ({ cwd }: { cwd: string }): { root: string } => ({
  root: runGit({ cwd, args: ["rev-parse", "--show-toplevel"] }).output.trim(),
});

export const headCommitSha = ({ cwd }: { cwd: string }): { commitSha: string } => ({
  commitSha: runGit({ cwd, args: ["rev-parse", "HEAD"] }).output.trim(),
});

const listPaths = ({ root, args }: { root: string; args: string[] }): { paths: string[] } => ({
  paths: runGit({ cwd: root, args })
    .output.split("\0")
    .filter((entry) => entry !== ""),
});

export const trackedFiles = ({ root }: { root: string }): { files: Set<string> } => ({
  files: new Set(listPaths({ root, args: ["ls-files", "-z"] }).paths),
});

const indexTree = ({ root }: { root: string }): { tree: Map<string, string> } => {
  const entries = listPaths({ root, args: ["ls-files", "-s", "-z"] }).paths.map((entry) => {
    const tabIndex = entry.indexOf("\t");
    const [, blobHash] = entry.slice(0, tabIndex).split(" ");
    return [entry.slice(tabIndex + 1), blobHash] as const;
  });
  return { tree: new Map([...entries].reverse()) };
};

const hashFiles = ({ root, paths }: { root: string; paths: string[] }): { hashes: string[] } => ({
  hashes:
    paths.length === 0
      ? []
      : runGit({
          cwd: root,
          args: ["hash-object", "--stdin-paths"],
          input: `${paths.join("\n")}\n`,
        })
          .output.trim()
          .split("\n"),
});

export const snapshotTree = ({ root }: { root: string }): { tree: Map<string, string> } => {
  const deletedPaths = new Set(listPaths({ root, args: ["ls-files", "-d", "-z"] }).paths);
  const changedPaths = [
    ...new Set([
      ...listPaths({ root, args: ["ls-files", "-m", "-z"] }).paths,
      ...listPaths({ root, args: ["ls-files", "-o", "--exclude-standard", "-z"] }).paths,
    ]),
  ].filter((filePath) => !deletedPaths.has(filePath) && !filePath.startsWith(STORE_PREFIX));
  const { hashes } = hashFiles({ root, paths: changedPaths });
  const entries = [
    ...[...indexTree({ root }).tree].filter(([filePath]) => !deletedPaths.has(filePath)),
    ...changedPaths.map((filePath, index) => [filePath, hashes[index]] as const),
  ];
  return {
    tree: new Map(entries.filter(([filePath]) => !filePath.startsWith(STORE_PREFIX))),
  };
};

export const directoryEntries = ({
  tree,
}: {
  tree: Map<string, string>;
}): { directories: Map<string, Set<string>> } => {
  const entries = [...tree.keys()].flatMap((filePath) => {
    const parts = filePath.split("/");
    return parts.map((name, depth) => [parts.slice(0, depth).join("/") || ".", name] as const);
  });
  const groups = Map.groupBy(entries, ([directory]) => directory);
  return {
    directories: new Map(
      [...groups].map(([directory, pairs]) => [directory, new Set(pairs.map(([, name]) => name))]),
    ),
  };
};
