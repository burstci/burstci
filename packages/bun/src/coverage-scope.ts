import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { guarded, type Plan, storeDirectory } from "@burstci/core";
import { z } from "zod";
import { rewriteHiddenSource } from "./hidden-source";
import { type Loader, loaderOf } from "./loader";

const COMMON_JS_PATTERN = /\bmodule\.exports\b|\bexports\.[\w$]+\s*=/;
const STAR_EXPORT_PATTERN = /\bexport\s*\*/;
const COMMON_JS_EXTENSION = /\.c[jt]s$/;
const META_NAME = "__burstciImportMeta";

const bunfigSchema = z.object({
  test: z
    .object({
      coverage: z.boolean().optional(),
      coveragePathIgnorePatterns: z.union([z.string(), z.array(z.string())]).optional(),
      coverageThreshold: z
        .union([z.number(), z.looseObject({ functions: z.number().optional() })])
        .optional(),
    })
    .default({}),
});

const configPath = ({ cwd, argv }: { cwd: string; argv: string[] }): { file: string } => {
  const index = argv.findIndex((argument) => argument === "--config" || argument === "-c");
  const inline = argv.find((argument) => argument.startsWith("--config="));
  const given = inline?.slice("--config=".length) ?? (index >= 0 ? argv[index + 1] : undefined);
  return { file: path.resolve(cwd, given ?? "bunfig.toml") };
};

export const coverageRequested = ({
  cwd,
  argv,
}: {
  cwd: string;
  argv: string[];
}): { enabled: boolean; functionsThreshold?: number; ignoredPatterns: string[] } => {
  const { file } = configPath({ cwd, argv });
  const bunfig = guarded({
    label: `reading ${file}`,
    run: () => (fs.existsSync(file) ? Bun.TOML.parse(fs.readFileSync(file, "utf8")) : {}),
    fallback: {},
  });
  const settings = bunfigSchema.safeParse(bunfig).data?.test;
  const threshold = settings?.coverageThreshold;
  const enabled =
    argv.some((argument) => argument.startsWith("--coverage")) || settings?.coverage === true;
  const functionsThreshold = typeof threshold === "number" ? threshold : threshold?.functions;
  return {
    enabled,
    functionsThreshold: enabled ? functionsThreshold : undefined,
    ignoredPatterns: [settings?.coveragePathIgnorePatterns ?? []].flat(),
  };
};

const importMetaOf = ({ file }: { file: string }) => {
  const directory = path.dirname(file);
  const values = {
    url: JSON.stringify(pathToFileURL(file).href),
    path: JSON.stringify(file),
    directory: JSON.stringify(directory),
  };
  return {
    declaration: `const ${META_NAME} = { ...import.meta, url: ${values.url}, path: ${values.path}, filename: ${values.path}, file: ${JSON.stringify(path.basename(file))}, dir: ${values.directory}, dirname: ${values.directory}, resolve: (specifier) => { const resolved = Bun.resolveSync(specifier, ${values.directory}); return resolved.startsWith("/") ? Bun.pathToFileURL(resolved).href : resolved }, require: (specifier) => import.meta.require(Bun.resolveSync(specifier, ${values.directory})) };\n`,
  };
};

export const createCoverageScope = ({ plan, enabled }: { plan: Plan; enabled: boolean }) => {
  const narrowing = enabled && !plan.runAll;
  const hiddenDirectory = path.join(
    storeDirectory({ root: plan.root }).directory,
    "node_modules",
    "unchanged",
  );
  const changedFiles = new Set(
    plan.changedFiles.map(({ filePath }) => path.join(plan.root, filePath)),
  );
  const transpilers = new Map<Loader, Bun.Transpiler>();
  const transpilerOf = ({ file }: { file: string }) => {
    const { loader } = loaderOf({ file });
    const existing = transpilers.get(loader);
    if (existing) return { transpiler: existing };
    const created = new Bun.Transpiler({ loader });
    transpilers.set(loader, created);
    return { transpiler: created };
  };

  const hiddenSources = new Map<string, string>();

  const hiddenSourceOf = ({ file, source }: { file: string; source: string }) => {
    const { contents } = rewriteHiddenSource({
      file,
      source,
      metaName: META_NAME,
      resolve: ({ value, required }) =>
        required ? createRequire(file).resolve(value) : Bun.resolveSync(value, path.dirname(file)),
    });
    return contents === undefined
      ? {}
      : { contents: `${importMetaOf({ file }).declaration}${contents}` };
  };

  const stubOf = ({ file, source }: { file: string; source: string }): { contents?: string } => {
    const relative = path.relative(plan.root, file);
    if (
      !narrowing ||
      relative.startsWith("..") ||
      changedFiles.has(file) ||
      COMMON_JS_EXTENSION.test(file) ||
      COMMON_JS_PATTERN.test(source)
    )
      return {};
    const exports = guarded({
      label: `scanning the exports of ${file}`,
      run: () => transpilerOf({ file }).transpiler.scan(source).exports,
      fallback: undefined,
    });
    const hasDefault = exports?.includes("default") ?? false;
    if (exports === undefined || (STAR_EXPORT_PATTERN.test(source) && hasDefault)) return {};
    const { contents } = hiddenSourceOf({ file, source });
    if (contents === undefined) return {};
    const hiddenPath = path.join(hiddenDirectory, relative);
    hiddenSources.set(hiddenPath, contents);
    const hidden = JSON.stringify(hiddenPath);
    return {
      contents: hasDefault
        ? `export { ${exports.join(", ")} } from ${hidden};\n`
        : `export * from ${hidden};\n`,
    };
  };

  const register = ({ build }: { build: Bun.PluginBuilder }) => {
    if (!narrowing) return;
    const filter = new RegExp(`^${hiddenDirectory.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/`);
    build.onResolve({ filter }, (resolved) => ({ path: resolved.path }));
    build.onLoad({ filter }, (loaded) => ({
      contents: hiddenSources.get(loaded.path) ?? "",
      loader: loaderOf({ file: loaded.path }).loader,
    }));
  };

  return { stubOf, register };
};
