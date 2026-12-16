import fs from "node:fs";
import path from "node:path";
import { guarded } from "@burstci/core";

const OUTPUT_DIRECTORIES = ["", "dist", "build", "public", "out"];

export const isFile = ({ filePath }: { filePath: string }): boolean => {
  return fs.statSync(filePath, { throwIfNoEntry: false })?.isFile() ?? false;
};

export const urlPathname = ({
  url,
  base,
}: {
  url: string;
  base?: string;
}): { pathname?: string } => {
  if (!URL.canParse(url, base)) return {};
  return {
    pathname: guarded<string | undefined>({
      label: `decoding the path of ${url}`,
      run: () => decodeURIComponent(new URL(url, base).pathname),
      fallback: undefined,
    }),
  };
};

export const createScriptLocator = ({
  serverReads,
  baseDirectories,
}: {
  serverReads: Set<string>;
  baseDirectories: string[];
}) => {
  const serverReadsByName = new Map(
    [...new Set([...serverReads].map((filePath) => path.basename(filePath)))].map((name) => [
      name,
      [...serverReads].filter((filePath) => path.basename(filePath) === name),
    ]),
  );
  const located = new Map<string, string | undefined>();
  const locate = ({ pathname }: { pathname: string }): string | undefined => {
    if (pathname.startsWith("/@fs/")) return pathname.slice(4);
    const [servedFile] = (serverReadsByName.get(path.posix.basename(pathname)) ?? [])
      .filter((filePath) => filePath.endsWith(pathname))
      .sort((left, right) => left.length - right.length);
    if (servedFile) return servedFile;
    return baseDirectories
      .flatMap((base) =>
        OUTPUT_DIRECTORIES.map((directory) => path.join(base, directory, pathname)),
      )
      .find((candidate) => isFile({ filePath: candidate }));
  };
  return ({ url }: { url: string }): { filePath?: string } => {
    const { pathname } = urlPathname({ url });
    if (pathname === undefined) return {};
    if (!located.has(pathname)) located.set(pathname, locate({ pathname }));
    return { filePath: located.get(pathname) };
  };
};
