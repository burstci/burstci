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
  const directoriesByName = Map.groupBy(
    manifests.filter((manifest) => manifest.name !== undefined),
    ({ name }) => name,
  );
  return {
    links: Object.fromEntries(
      manifests.map(({ directory, specifiers }) => [
        directory,
        specifiers.flatMap(([name, specifier]) => {
          const localPath = LOCAL_PATH.exec(specifier)?.[1];
          return localPath === undefined
            ? (directoriesByName.get(WORKSPACE_ALIAS.exec(specifier)?.[1] ?? name) ?? []).map(
                (manifest) => manifest.directory,
              )
            : [path.join(directory, localPath, ".")];
        }),
      ]),
    ),
  };
};

const spreadChanges = ({
  frontier,
  dependents,
  found,
}: {
  frontier: [string, string][];
  dependents: Map<string, string[]>;
  found: ReadonlyMap<string, string>;
}): ReadonlyMap<string, string> => {
  const next = frontier.flatMap(([directory, changed]) =>
    (dependents.get(directory) ?? []).map((dependent): [string, string] => [dependent, changed]),
  );
  const fresh = [...new Map(next.filter(([dependent]) => !found.has(dependent)))];
  return fresh.length === 0
    ? found
    : spreadChanges({ frontier: fresh, dependents, found: new Map([...found, ...fresh]) });
};

export const changedLocalDependencies = ({
  links,
  changedDirectories,
}: {
  links: Record<string, string[]>;
  changedDirectories: Set<string>;
}): { changedDependencyOf: ReadonlyMap<string, string> } => {
  const edges = Object.entries(links).flatMap(([directory, dependencies]) =>
    dependencies.map((dependency) => ({ dependency, directory })),
  );
  const dependents = new Map(
    [...Map.groupBy(edges, ({ dependency }) => dependency)].map(([dependency, group]) => [
      dependency,
      group.map(({ directory }) => directory),
    ]),
  );
  const seeds = [...changedDirectories].map((directory): [string, string] => [
    directory,
    directory,
  ]);
  return {
    changedDependencyOf: spreadChanges({ frontier: seeds, dependents, found: new Map(seeds) }),
  };
};
