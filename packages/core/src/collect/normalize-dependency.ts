import fs from "node:fs";
import { guarded } from "../failure";
import { type DependencyEntry, type DependencyKind, UNRECORDED_SUBPROCESS } from "../record";

const PACKAGE_PATTERN = /\/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?((?:@[^/]+\/)?[^/]+)\//;
const PNPM_PACKAGE_PATTERN = /\/node_modules\/\.pnpm\/((?:@[^+/]+\+)?[^/]+?)@([^/_]+)/;
const PNPM_STORE_PATTERN = /\/store\/v\d+\/links\/(?:@\/)?((?:@[^/]+\/)?[^/]+)\/([^/]+)/;

export type NormalizedDependency = { kind: DependencyKind; value: string };

export const realPathOrSelf = ({ filePath }: { filePath: string }): { realPath: string } => {
  if (!fs.existsSync(filePath)) return { realPath: filePath };
  return {
    realPath: guarded({
      label: `resolving the real path of ${filePath}`,
      run: () => fs.realpathSync(filePath),
      fallback: filePath,
    }),
  };
};

type PackageLocation =
  | { kind: "package"; packageName: string }
  | { kind: "unnamed-package" }
  | { kind: "source" };

export type NormalizedResult =
  | { kind: "kept"; dependency: NormalizedDependency }
  | { kind: "dropped" };

const DROPPED: NormalizedResult = { kind: "dropped" };

const locatePackage = ({ filePath, root }: { filePath: string; root: string }): PackageLocation => {
  const storeMatch = PNPM_STORE_PATTERN.exec(filePath);
  if (storeMatch) return { kind: "package", packageName: `${storeMatch[1]}@${storeMatch[2]}` };
  if (!filePath.includes("/node_modules/")) return { kind: "source" };
  const pnpmMatch = PNPM_PACKAGE_PATTERN.exec(filePath);
  if (pnpmMatch)
    return { kind: "package", packageName: `${pnpmMatch[1].replace("+", "/")}@${pnpmMatch[2]}` };
  const packageMatch = PACKAGE_PATTERN.exec(`${filePath}/`);
  if (packageMatch && filePath.startsWith(`${root}/`))
    return { kind: "package", packageName: `${packageMatch[1]}@?` };
  return { kind: "unnamed-package" };
};

const kept = ({ dependency }: { dependency: NormalizedDependency }): NormalizedResult => ({
  kind: "kept",
  dependency,
});

export const normalizeDependency = ({
  entry,
  root,
}: {
  entry: DependencyEntry;
  root: string;
}): NormalizedResult => {
  const { kind, filePath } = entry;
  if (kind === "command") return kept({ dependency: { kind, value: filePath } });
  const location = locatePackage({ filePath, root });
  if (location.kind === "package")
    return kept({ dependency: { kind: "package", value: location.packageName } });
  if (location.kind === "unnamed-package") return DROPPED;
  const { realPath } = realPathOrSelf({ filePath });
  const keptKind =
    (kind === "read" || kind === "module") && !fs.existsSync(filePath) ? "exists" : kind;
  if (realPath === root) return kept({ dependency: { kind: keptKind, value: "." } });
  if (!realPath.startsWith(`${root}/`)) return DROPPED;
  const relativePath = realPath.slice(root.length + 1);
  if (keptKind === "list" && relativePath === ".git")
    return kept({ dependency: { kind: "command", value: UNRECORDED_SUBPROCESS } });
  return relativePath.startsWith(".git/")
    ? DROPPED
    : kept({ dependency: { kind: keptKind, value: relativePath } });
};

export const createDependencyNormalizer = ({ root }: { root: string }) => {
  const results = new Map<string, NormalizedResult>();
  const normalize = ({ entry }: { entry: DependencyEntry }): NormalizedResult => {
    const key = `${entry.kind}\0${entry.filePath}`;
    const cached = results.get(key);
    if (cached) return cached;
    const result = normalizeDependency({ entry, root });
    results.set(key, result);
    return result;
  };
  return { normalize };
};
