import path from "node:path";
import type { z } from "zod";
import type { RecordData, TestDependencies } from "../record";
import { type Snapshot, TSCONFIG_PATTERN } from "../snapshot";
import type { Reason } from "./reason-kinds";

export const TEST_FILE_PATTERN = /[._](test|spec)\.[cm]?[jt]sx?$/;
export const TEST_TOOL_CONFIG_PATTERN =
  /(^|\/)(vitest|vite|jest|playwright)\.(config|workspace)\.[^/]+$|(^|\/)vitest\.workspace\.[^/]+$|(^|\/)bunfig\.toml$/;
export const CI_CONFIG_PATTERN = /^\.github\/(workflows|actions)\//;
const LOCKFILE_PATTERN = /(^|\/)(package-lock\.json|yarn\.lock|bun\.lockb?|npm-shrinkwrap\.json)$/;
const EXTENDS_PATTERN = /"extends"\s*:\s*(\[[^\]]*\]|"[^"]*")/;
const MAXIMUM_EXTENDS_DEPTH = 5;

const isSameSet = ({ left, right }: { left?: Set<string>; right?: Set<string> }): boolean =>
  left !== undefined &&
  right !== undefined &&
  left.size === right.size &&
  [...left].every((value) => right.has(value));

type JsonValue = string[] | Record<string, z.core.util.JSONType>;

const isSameJson = ({ left, right }: { left?: JsonValue; right?: JsonValue }): boolean =>
  JSON.stringify(left) === JSON.stringify(right);

export const parentDirectory = ({ filePath }: { filePath: string }): { directory: string } => {
  const directory = path.posix.dirname(filePath);
  return { directory: directory === "." ? "" : directory };
};

export const packageNameOf = ({ packageId }: { packageId: string }): { name: string } => ({
  name: packageId.slice(0, packageId.lastIndexOf("@")),
});

const extendedPaths = ({ text }: { text: string }): { references: string[] } => {
  const match = text.match(EXTENDS_PATTERN);
  return {
    references: match ? [...match[1].matchAll(/"([^"]+)"/g)].map(([, reference]) => reference) : [],
  };
};

const extendsAny = ({
  tsconfigPath,
  references,
  reached,
}: {
  tsconfigPath: string;
  references: string[];
  reached: Set<string>;
}): boolean =>
  references.some((reference) => {
    const jsonReference = reference.endsWith(".json") ? reference : `${reference}/tsconfig.json`;
    const resolved = path.posix.normalize(
      path.posix.join(path.posix.dirname(tsconfigPath), jsonReference),
    );
    return [...reached].some(
      (reachedPath) =>
        resolved === reachedPath ||
        reachedPath.endsWith(`/${jsonReference.replace(/^[./]+/, "")}`) ||
        reachedPath.endsWith(`/${reference.replace(/^[./]+/, "")}`),
    );
  });

const reachTsconfigs = ({
  reached,
  tsconfigTexts,
  depth,
}: {
  reached: Set<string>;
  tsconfigTexts: Record<string, string>;
  depth: number;
}): { reached: Set<string> } => {
  const added = Object.entries(tsconfigTexts)
    .filter(([tsconfigPath]) => !reached.has(tsconfigPath))
    .filter(([tsconfigPath, text]) =>
      extendsAny({ tsconfigPath, references: extendedPaths({ text }).references, reached }),
    )
    .map(([tsconfigPath]) => tsconfigPath);
  if (added.length === 0 || depth >= MAXIMUM_EXTENDS_DEPTH) return { reached };
  return reachTsconfigs({
    reached: new Set([...reached, ...added]),
    tsconfigTexts,
    depth: depth + 1,
  });
};

export const tsconfigDirectories = ({
  changedFiles,
  tsconfigTexts,
}: {
  changedFiles: Set<string>;
  tsconfigTexts: Record<string, string>;
}): { directories: Set<string> } => {
  const changedJson = [...changedFiles].filter((filePath) => filePath.endsWith(".json"));
  if (changedJson.length === 0) return { directories: new Set() };
  const { reached } = reachTsconfigs({ reached: new Set(changedJson), tsconfigTexts, depth: 0 });
  return {
    directories: new Set(
      [...reached]
        .filter((filePath) => TSCONFIG_PATTERN.test(filePath))
        .map((filePath) => parentDirectory({ filePath }).directory),
    ),
  };
};

export const packageChanges = ({
  changedFiles,
  record,
  snapshot,
}: {
  changedFiles: Set<string>;
  record: RecordData;
  snapshot: Snapshot;
}) => {
  const changedPackageNames = new Set(
    [...changedFiles]
      .filter((filePath) => filePath.endsWith("pnpm-lock.yaml"))
      .flatMap((lockfile) => {
        const recorded = record.pnpmVersions[lockfile] ?? {};
        const current = snapshot.pnpmVersions[lockfile] ?? {};
        return [...new Set([...Object.keys(recorded), ...Object.keys(current)])].filter(
          (name) => !isSameJson({ left: recorded[name], right: current[name] }),
        );
      }),
  );
  const resolveChangedDirectories = new Set(
    [...changedFiles]
      .filter((filePath) => filePath.endsWith("package.json"))
      .filter(
        (filePath) =>
          !isSameJson({
            left: record.packageJsonResolveFields[filePath],
            right: snapshot.packageJsonResolveFields[filePath],
          }),
      )
      .map((filePath) => parentDirectory({ filePath }).directory || "."),
  );
  return {
    changedPackageNames,
    anyPackageChanged: [...changedFiles].some((filePath) => LOCKFILE_PATTERN.test(filePath)),
    resolveChangedDirectories,
  };
};

export type TreeView = { tree: Map<string, string>; directories: Map<string, Set<string>> };

const exists = ({ view, filePath }: { view: TreeView; filePath: string }): boolean =>
  view.tree.has(filePath) || view.directories.has(filePath);

export const listingChange = ({
  dependencies,
  recorded,
  current,
}: {
  dependencies: TestDependencies;
  recorded: TreeView;
  current: TreeView;
}): { reason?: Reason } => {
  const changedPath = dependencies.checkedPaths.find(
    (filePath) => exists({ view: recorded, filePath }) !== exists({ view: current, filePath }),
  );
  if (changedPath !== undefined) return { reason: { kind: "exists", subject: changedPath } };
  const changedDirectory = dependencies.listedDirectories.find((directory) => {
    const left = recorded.directories.get(directory);
    const right = current.directories.get(directory);
    return !(left === right || isSameSet({ left, right }));
  });
  return changedDirectory === undefined
    ? {}
    : { reason: { kind: "list", subject: changedDirectory } };
};
