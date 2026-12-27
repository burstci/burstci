import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { snapshotTree } from "./git";
import { parseJson } from "./parse-json";
import type { RecordData } from "./record";
import { localPackageLinks } from "./select/local-dependencies";

const RESOLVE_FIELDS = ["exports", "imports", "type", "main", "module", "name", "browser"];
export const TSCONFIG_PATTERN = /(^|\/)[jt]sconfig[^/]*\.json$/;
const COMMENT_READERS =
  /"(?:typia|ts-patch|ttypescript|ts-auto-mock|@nestia\/[\w-]+|@deepkit\/type(?:-compiler)?)"\s*:/;
const VUE_TYPE_READER = /"@vue\/babel-plugin-resolve-type"\s*:/;
const PNPM_SECTION_PATTERN = /^(packages|snapshots):\s*$/;
const PNPM_ENTRY_PATTERN = /^ {2}'?(\/?(@?[^@'\s]+)@([^:('\s]+))/;

export const pnpmVersions = ({
  text,
}: {
  text: string;
}): { versions: Record<string, string[]> } => {
  const entries = text
    .split(/\n(?=\S)/)
    .filter((section) => PNPM_SECTION_PATTERN.test(section.split("\n")[0]))
    .flatMap((section) => section.split("\n").slice(1))
    .flatMap((line) => {
      const match = line.match(PNPM_ENTRY_PATTERN);
      return match ? [[match[2].replace(/^\//, ""), match[3]] as const] : [];
    });
  const groups = Map.groupBy(entries, ([name]) => name);
  return {
    versions: Object.fromEntries(
      [...groups].map(([name, pairs]) => [
        name,
        [...new Set(pairs.map(([, version]) => version))].sort(),
      ]),
    ),
  };
};

export const resolveFields = ({
  text,
}: {
  text: string;
}): { fields: Record<string, z.core.util.JSONType> } => {
  const { value } = parseJson({ text, schema: z.record(z.string(), z.json()) });
  if (value === undefined) return { fields: { unreadable: true } };
  return {
    fields: Object.fromEntries(
      RESOLVE_FIELDS.filter((field) => field in value).map((field) => [field, value[field]]),
    ),
  };
};

const contentsOf = ({ root, tree }: { root: string; tree: Map<string, string> }) => {
  const filePaths = [...tree.keys()].filter((filePath) => !filePath.includes("node_modules/"));
  const textOf = (filePath: string) => fs.readFileSync(path.join(root, filePath), "utf8");
  const packageJsonTexts = filePaths
    .filter((filePath) => filePath.endsWith("package.json"))
    .map((filePath): [string, string] => [filePath, textOf(filePath)]);
  return {
    pnpmVersions: Object.fromEntries(
      filePaths
        .filter((filePath) => filePath.endsWith("pnpm-lock.yaml"))
        .map((filePath) => [filePath, pnpmVersions({ text: textOf(filePath) }).versions]),
    ),
    packageJsonResolveFields: Object.fromEntries(
      packageJsonTexts.map(([filePath, text]) => [filePath, resolveFields({ text }).fields]),
    ),
    localPackageLinks: localPackageLinks({ packageJsonTexts }).links,
    readsComments: packageJsonTexts.some(([, text]) => COMMENT_READERS.test(text)),
    readsTypes:
      packageJsonTexts.some(([, text]) => VUE_TYPE_READER.test(text)) ||
      filePaths.some((filePath) => filePath.endsWith(".vue")),
    tsconfigTexts: Object.fromEntries(
      filePaths
        .filter((filePath) => TSCONFIG_PATTERN.test(filePath))
        .map((filePath) => [filePath, textOf(filePath)]),
    ),
  };
};

export type Snapshot = Pick<
  RecordData,
  "pnpmVersions" | "packageJsonResolveFields" | "tsconfigTexts"
> & {
  tree: Map<string, string>;
  localPackageLinks: Record<string, string[]>;
  readsComments: boolean;
  readsTypes: boolean;
};

export const takeSnapshot = ({ root }: { root: string }): { snapshot: Snapshot } => {
  const { tree } = snapshotTree({ root });
  return { snapshot: { tree, ...contentsOf({ root, tree }) } };
};
