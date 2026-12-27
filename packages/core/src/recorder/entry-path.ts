import type { PathLike } from "node:fs";
import { isBuiltin } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { guarded } from "../failure";
import type { DependencyKind } from "../record";

const NODE_MODULES_PACKAGE_PATTERN = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/@.][^/]*)(?:\/|$)/;
const PNPM_STORE_PACKAGE_PATTERN =
  /^(.*\/store\/v\d+\/links\/(?:@\/)?(?:@[^/]+\/)?[^/]+\/[^/]+)(?:\/|$)/;
const COLLAPSED_KINDS = new Set<DependencyKind>(["read", "exists", "list", "module"]);
const IGNORED_PREFIXES = ["\0", "virtual:", "data:"];

export type PathValue = PathLike | number | null | undefined;

export const pathValueSchema = z.union([
  z.string(),
  z.number(),
  z.instanceof(URL),
  z.instanceof(Buffer),
]);

export const toPathString = ({ value }: { value: PathValue }): { text?: string } => {
  if (typeof value === "string") return { text: value };
  if (value instanceof URL) return { text: value.href };
  if (Buffer.isBuffer(value)) return { text: value.toString() };
  return {};
};

const fromFileUrl = ({ text }: { text: string }): { filePath?: string } => {
  return {
    filePath: guarded<string | undefined>({
      label: `converting the file URL ${text}`,
      run: () => fileURLToPath(text),
      fallback: undefined,
    }),
  };
};

const absolutePathOf = ({ text }: { text: string }): { filePath?: string } => {
  const withoutPrefix = text.replace(/^mock:/, "").replace(/^\/@fs\//, "/");
  if (withoutPrefix === "" || IGNORED_PREFIXES.some((prefix) => withoutPrefix.startsWith(prefix)))
    return {};
  if (!withoutPrefix.startsWith("/") && !withoutPrefix.startsWith(".") && isBuiltin(withoutPrefix))
    return {};
  if (withoutPrefix.startsWith("file://")) return fromFileUrl({ text: withoutPrefix });
  if (path.isAbsolute(withoutPrefix)) return { filePath: withoutPrefix };
  if (
    withoutPrefix.includes("\0") ||
    withoutPrefix.startsWith("node:") ||
    withoutPrefix.includes("://")
  )
    return {};
  return { filePath: path.resolve(withoutPrefix) };
};

export const recordingEntry = ({
  kind,
  value,
}: {
  kind: DependencyKind;
  value: PathValue;
}): { entry?: string } => {
  const { text } = toPathString({ value });
  if (text === undefined) return {};
  if (kind === "command") return { entry: `${kind}:${text}` };
  const { filePath } = absolutePathOf({ text });
  if (filePath === undefined) return {};
  const packageMatch = COLLAPSED_KINDS.has(kind)
    ? (NODE_MODULES_PACKAGE_PATTERN.exec(filePath) ?? PNPM_STORE_PACKAGE_PATTERN.exec(filePath))
    : null;
  return { entry: packageMatch ? `package:${packageMatch[1]}` : `${kind}:${filePath}` };
};
