import path from "node:path";
import { z } from "zod";
import { parseJson } from "../parse-json";

const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;

const dependencyMapSchema = z.record(z.string(), z.string()).optional();

const manifestSchema = z.looseObject({
  name: z.string().optional(),
  dependencies: dependencyMapSchema,
  devDependencies: dependencyMapSchema,
  peerDependencies: dependencyMapSchema,
  optionalDependencies: dependencyMapSchema,
});

const WORKSPACE_ALIAS = /^workspace:((?:@[^/@]+\/)?[^@]+)@/;
const LOCAL_PATH = /^(?:file|link|portal):(.+)$/;

type Manifest = { directory: string; name?: string; specifiers: [string, string][] };

const manifestOf = ({ filePath, text }: { filePath: string; text: string }): Manifest => {
  const value = parseJson({ text, schema: manifestSchema }).value ?? {};
  return {
    directory: path.dirname(filePath),
    name: value.name,
    specifiers: DEPENDENCY_FIELDS.flatMap((field) => Object.entries(value[field] ?? {})),
  };
};

export const localPackageLinks = ({
  packageJsonTexts,
}: {
  packageJsonTexts: [string, string][];
}): { links: Record<string, string[]> } => {
  const manifests = packageJsonTexts.map(([filePath, text]) => manifestOf({ filePath, text }));
  const directoryByName = new Map(
    manifests.flatMap(({ directory, name }) => (name === undefined ? [] : [[name, directory]])),
  );
  return {
    links: Object.fromEntries(
      manifests.map(({ directory, specifiers }) => [
        directory,
        specifiers.flatMap(([name, specifier]) => {
          const localPath = LOCAL_PATH.exec(specifier)?.[1];
          const target =
            localPath === undefined
              ? directoryByName.get(WORKSPACE_ALIAS.exec(specifier)?.[1] ?? name)
              : path.join(directory, localPath);
          return target === undefined ? [] : [target];
        }),
      ]),
    ),
  };
};

const closureOf = ({
  directory,
  links,
  visited,
}: {
  directory: string;
  links: Record<string, string[]>;
  visited: ReadonlySet<string>;
}): ReadonlySet<string> =>
  (links[directory] ?? []).reduce<ReadonlySet<string>>(
    (found, dependency) =>
      found.has(dependency)
        ? found
        : closureOf({ directory: dependency, links, visited: new Set(found).add(dependency) }),
    visited,
  );

export const localDependencyClosures = ({
  links,
}: {
  links: Record<string, string[]>;
}): { localDependencies: Map<string, ReadonlySet<string>> } => ({
  localDependencies: new Map(
    Object.keys(links).map((directory) => [
      directory,
      closureOf({ directory, links, visited: new Set([directory]) }),
    ]),
  ),
});
