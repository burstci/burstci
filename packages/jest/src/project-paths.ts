import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { guardedAsync } from "@burstci/core";
import { z } from "zod";
import { type JestConfig, jestConfigSchema } from "./shared-state";
import { foundJestCore } from "./version-check";

type ProjectEntry = string | JestConfig;
type LoadedProject = { entry: ProjectEntry; configPath: string | null };

const functionSchema = <Callable>() => z.custom<Callable>((value) => typeof value === "function");

const jestConfigModuleSchema = z.looseObject({
  readInitialOptions: functionSchema<(projectPath: string) => Promise<object>>().optional(),
  replaceRootDirInPath: functionSchema<(rootDir: string, filePath: string) => string>(),
  constants: z.looseObject({ JEST_CONFIG_EXT_ORDER: z.array(z.string()) }),
});
const globModuleSchema = z.looseObject({
  sync: functionSchema<(pattern: string, options: { windowsPathsNoEscape: boolean }) => string[]>(),
});
const initialOptionsSchema = z.looseObject({
  config: jestConfigSchema.optional().catch(undefined),
  configPath: z.string().nullable(),
});

const LOADING = "loading";
const loadingProjects = new Set<string>();

export const isLoadingProjects = () => loadingProjects.has(LOADING);

const loadJestConfigModule = ({ coreFile }: { coreFile: string }) => {
  const requireFromCore = createRequire(coreFile);
  return {
    jestConfig: jestConfigModuleSchema.parse(requireFromCore("jest-config")),
    requireFromJestConfig: createRequire(requireFromCore.resolve("jest-config")),
  };
};

const isReadableProject = ({ file, extensions }: { file: string; extensions: string[] }) => {
  const stats = fs.lstatSync(file, { throwIfNoEntry: false });
  return (
    stats === undefined ||
    stats.isDirectory() ||
    extensions.some((extension) => file.endsWith(extension))
  );
};

const expandProjects = async ({
  projects,
  rootDir,
  coreFile,
}: {
  projects: ProjectEntry[];
  rootDir: string;
  coreFile: string;
}): Promise<{ projects: ProjectEntry[] }> => {
  const { jestConfig, requireFromJestConfig } = loadJestConfigModule({ coreFile });
  const { readInitialOptions } = jestConfig;
  if (readInitialOptions === undefined) return { projects };
  const { sync } = globModuleSchema.parse(requireFromJestConfig("glob"));
  const loadProject = async ({ file }: { file: string }): Promise<LoadedProject> => {
    const { config, configPath } = initialOptionsSchema.parse(await readInitialOptions(file));
    return { entry: config ?? file, configPath };
  };
  loadingProjects.add(LOADING);
  const loaded = await Promise.all(
    projects.flatMap((entry): Promise<LoadedProject>[] => {
      if (typeof entry !== "string") return [Promise.resolve({ entry, configPath: null })];
      const pattern = jestConfig.replaceRootDirInPath(rootDir, entry);
      const matches = sync(pattern, { windowsPathsNoEscape: true }).map((match) =>
        path.resolve(match),
      );
      return (matches.length > 0 ? matches : [pattern])
        .filter((file) =>
          isReadableProject({ file, extensions: jestConfig.constants.JEST_CONFIG_EXT_ORDER }),
        )
        .map((file) => loadProject({ file }));
    }),
  ).finally(() => loadingProjects.delete(LOADING));
  const configPaths = loaded.flatMap(({ configPath }) => (configPath === null ? [] : [configPath]));
  return new Set(configPaths).size === configPaths.length
    ? { projects: loaded.map(({ entry }) => entry) }
    : { projects };
};

export const readProjectPaths = async ({
  projects,
  rootDir,
}: {
  projects: ProjectEntry[] | undefined;
  rootDir: string;
}): Promise<{ projects: ProjectEntry[] | undefined }> => {
  const { coreFile } = foundJestCore();
  return coreFile !== undefined && projects?.some((entry) => typeof entry === "string")
    ? guardedAsync({
        label: "reading the Jest projects written as paths",
        run: () => expandProjects({ projects, rootDir, coreFile }),
        fallback: { projects },
      })
    : { projects };
};
