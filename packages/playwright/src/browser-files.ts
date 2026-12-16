import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseJson } from "@burstci/core";
import { z } from "zod";
import { createScriptLocator, isFile, urlPathname } from "./script-location";

const SCRIPT_EXTENSION_PATTERN = /\.[cm]?[jt]sx?$|\.vue$|\.svelte$/;

const scriptLineSchema = z.object({
  test: z.string(),
  url: z.string(),
  sourceMapUrl: z.string().optional(),
  sources: z.array(z.string()).optional(),
  sourceRoot: z.string().optional(),
});

type ScriptLine = z.infer<typeof scriptLineSchema>;

const readScriptLines = ({ directory }: { directory: string }): { lines: ScriptLine[] } => ({
  lines: fs
    .readdirSync(directory)
    .filter((fileName) => fileName.endsWith(".jsonl"))
    .flatMap((fileName) => fs.readFileSync(path.join(directory, fileName), "utf8").split("\n"))
    .flatMap((text) => {
      const { value } = parseJson({ text, schema: scriptLineSchema });
      return value ? [value] : [];
    }),
});

const sourceMapDirectory = ({
  line,
  scriptFile,
}: {
  line: ScriptLine;
  scriptFile?: string;
}): { directory?: string } => {
  if (!scriptFile) return {};
  const scriptPath = urlPathname({ url: line.url }).pathname;
  const mapPath =
    line.sourceMapUrl && !line.sourceMapUrl.startsWith("data:")
      ? urlPathname({ url: line.sourceMapUrl }).pathname
      : undefined;
  const relative =
    scriptPath !== undefined && mapPath !== undefined
      ? path.posix.relative(path.posix.dirname(scriptPath), path.posix.dirname(mapPath))
      : "";
  return { directory: path.join(path.dirname(scriptFile), relative) };
};

const sourceFile = ({
  source,
  line,
  mapDirectory,
  configDirectory,
  baseDirectories,
}: {
  source: string;
  line: ScriptLine;
  mapDirectory?: string;
  configDirectory: string;
  baseDirectories: string[];
}): { filePath?: string } => {
  const full = `${line.sourceRoot ? line.sourceRoot.replace(/\/?$/, "/") : ""}${source}`;
  if (/^webpack:\/\//.test(full))
    return { filePath: path.join(configDirectory, full.replace(/^webpack:\/\/[^/]*\//, "")) };
  if (full.startsWith("file://")) return { filePath: fileURLToPath(full) };
  if (path.isAbsolute(full) && isFile({ filePath: full })) return { filePath: full };
  if (mapDirectory) return { filePath: path.resolve(mapDirectory, full) };
  const base =
    line.sourceMapUrl && !line.sourceMapUrl.startsWith("data:") ? line.sourceMapUrl : line.url;
  const { pathname } = urlPathname({ url: full, base });
  if (pathname === undefined) return {};
  return {
    filePath: baseDirectories
      .map((directory) => path.join(directory, pathname))
      .find((candidate) => isFile({ filePath: candidate })),
  };
};

export const browserFilesByTest = ({
  scriptsDirectory,
  root,
  configDirectory,
  serverReads,
}: {
  scriptsDirectory: string;
  root: string;
  configDirectory: string;
  serverReads: Set<string>;
}): { filesByTest: Map<string, Set<string>>; unresolved: string[] } => {
  if (!fs.existsSync(scriptsDirectory)) return { filesByTest: new Map(), unresolved: [] };
  const baseDirectories = [...new Set([configDirectory, root])];
  const locate = createScriptLocator({ serverReads, baseDirectories });
  const resolved = readScriptLines({ directory: scriptsDirectory }).lines.map((line) => {
    const { filePath: scriptFile } = locate({ url: line.url });
    const { directory: mapDirectory } = sourceMapDirectory({ line, scriptFile });
    const sourceFiles = (line.sources ?? [])
      .filter((source) => source !== "")
      .flatMap((source) => {
        const { filePath } = sourceFile({
          source,
          line,
          mapDirectory,
          configDirectory,
          baseDirectories,
        });
        return filePath && isFile({ filePath }) ? [filePath] : [];
      });
    const files = [...(scriptFile ? [scriptFile] : []), ...sourceFiles];
    const looksLikeScript = SCRIPT_EXTENSION_PATTERN.test(String(URL.parse(line.url)?.pathname));
    const isUnresolved = line.sources ? files.length === 0 : !scriptFile && looksLikeScript;
    return { test: line.test, files, unresolvedUrl: isUnresolved ? line.url : undefined };
  });
  const tests = [...new Set(resolved.map(({ test }) => test))];
  return {
    filesByTest: new Map(
      tests.map((test) => [
        test,
        new Set(resolved.filter((entry) => entry.test === test).flatMap(({ files }) => files)),
      ]),
    ),
    unresolved: [
      ...new Set(resolved.flatMap(({ unresolvedUrl }) => (unresolvedUrl ? [unresolvedUrl] : []))),
    ],
  };
};
