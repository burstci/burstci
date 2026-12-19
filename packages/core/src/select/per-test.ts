import type { FunctionChange } from "../functions/changed-functions";
import { type RecordData, type TestDependencies, UNRECORDED_SUBPROCESS } from "../record";
import { listingChange, packageNameOf, type TreeView } from "./rules";

export type SelectionContext = {
  record: RecordData;
  recorded: TreeView;
  current: TreeView;
  changedFiles: Set<string>;
  changedDirectories: Set<string>;
  configDirectories: Set<string>;
  tsconfigPrefixes: string[];
  changedPackageNames: Set<string>;
  anyPackageChanged: boolean;
  resolveChangedDirectories: Set<string>;
  packageDirectories: string[];
  functionChanges: Map<string, FunctionChange>;
  usePreviousFailures: boolean;
  coverWholeFiles: boolean;
};

const ownerPackage = ({
  context,
  filePath,
}: {
  context: SelectionContext;
  filePath: string;
}): { directory: string } => ({
  directory:
    context.packageDirectories.find(
      (directory) => directory === "." || filePath.startsWith(`${directory}/`),
    ) ?? ".",
});

const generatedFileChange = ({
  context,
  filePath,
  visited,
}: {
  context: SelectionContext;
  filePath: string;
  visited: Set<string>;
}): { cause?: string } => {
  if (visited.has(filePath)) return {};
  const nextVisited = new Set([...visited, filePath]);
  const sources = context.record.generatedFiles[filePath];
  if (sources.commands.includes(UNRECORDED_SUBPROCESS)) return { cause: "subprocess" };
  const { reason: listing } = listingChange({
    dependencies: sources,
    recorded: context.recorded,
    current: context.current,
  });
  if (listing !== undefined) return { cause: listing };
  const changedSource = sources.readFiles.find((source) => context.changedFiles.has(source));
  if (changedSource !== undefined) return { cause: changedSource };
  const nestedCause = sources.readFiles
    .filter(
      (source) =>
        Object.hasOwn(context.record.generatedFiles, source) && !context.recorded.tree.has(source),
    )
    .map((source) => generatedFileChange({ context, filePath: source, visited: nextVisited }).cause)
    .find((cause) => cause !== undefined);
  if (nestedCause !== undefined) return { cause: nestedCause };
  const changedPackage = sources.packages.find((packageId) =>
    context.changedPackageNames.has(packageNameOf({ packageId }).name),
  );
  return changedPackage === undefined ? {} : { cause: `package:${changedPackage}` };
};

const changedFileReason = ({
  context,
  testFile,
  dependencies,
  filePath,
}: {
  context: SelectionContext;
  testFile: string;
  dependencies: TestDependencies;
  filePath: string;
}): { reason?: string } => {
  const change = context.functionChanges.get(filePath);
  if (
    change === undefined ||
    change.kind === "outside" ||
    !dependencies.instrumentedFiles.includes(filePath) ||
    dependencies.commands.length > 0
  )
    return { reason: `read:${filePath}` };
  const calledIndex = (context.record.calls[testFile][filePath] ?? []).find(
    (index) => context.coverWholeFiles || change.indices.has(index),
  );
  return calledIndex === undefined ? {} : { reason: `function:${filePath}#${calledIndex}` };
};

const readFileReason = ({
  context,
  testFile,
  dependencies,
  filePath,
}: {
  context: SelectionContext;
  testFile: string;
  dependencies: TestDependencies;
  filePath: string;
}): { reason?: string } => {
  const tracked = context.recorded.tree.has(filePath) || context.current.tree.has(filePath);
  if (tracked && context.changedFiles.has(filePath))
    return changedFileReason({ context, testFile, dependencies, filePath });
  if (Object.hasOwn(context.record.generatedFiles, filePath)) {
    const { cause } = generatedFileChange({ context, filePath, visited: new Set() });
    return cause === undefined ? {} : { reason: `generated:${filePath} <- ${cause}` };
  }
  if (tracked) return {};
  const { directory } = ownerPackage({ context, filePath });
  return context.changedDirectories.has(directory) && !filePath.startsWith("node_modules")
    ? { reason: `owner:${directory} via ${filePath}` }
    : {};
};

const firstReason = (checks: Array<() => { reason?: string }>): { reason?: string } =>
  checks.reduce<{ reason?: string }>(
    (found, check) => (found.reason === undefined ? check() : found),
    {},
  );

export const reasonToRun = ({
  context,
  testFile,
  dependencies,
}: {
  context: SelectionContext;
  testFile: string;
  dependencies: TestDependencies;
}): { reason?: string } => {
  const readFiles = dependencies.readFiles;
  return firstReason([
    () => (context.changedFiles.has(testFile) ? { reason: "self" } : {}),
    () => {
      const directory = [...context.configDirectories].find((configDirectory) =>
        testFile.startsWith(`${configDirectory}/`),
      );
      return directory === undefined ? {} : { reason: `config:${directory}` };
    },
    () =>
      context.usePreviousFailures && context.record.failedTests.includes(testFile)
        ? { reason: "previous-failure" }
        : {},
    () => (dependencies.commands.includes(UNRECORDED_SUBPROCESS) ? { reason: "subprocess" } : {}),
    () => {
      const filePath = readFiles.find((readFile) =>
        context.tsconfigPrefixes.some((prefix) => readFile.startsWith(prefix)),
      );
      return filePath === undefined ? {} : { reason: `tsconfig:${filePath}` };
    },
    ...readFiles.map(
      (filePath) => () => readFileReason({ context, testFile, dependencies, filePath }),
    ),
    () => listingChange({ dependencies, recorded: context.recorded, current: context.current }),
    () => {
      const packageId = dependencies.packages.find(
        (candidate) =>
          context.anyPackageChanged ||
          context.changedPackageNames.has(packageNameOf({ packageId: candidate }).name),
      );
      return packageId === undefined ? {} : { reason: `package:${packageId}` };
    },
    () => {
      const filePath = readFiles.find((readFile) =>
        [...context.resolveChangedDirectories].some(
          (directory) => directory === "." || readFile.startsWith(`${directory}/`),
        ),
      );
      return filePath === undefined ? {} : { reason: `resolve:${filePath}` };
    },
  ]);
};
