import type { FunctionChange } from "../functions/changed-functions";
import { type RecordData, type TestDependencies, UNRECORDED_SUBPROCESS } from "../record";
import { type Reason, reasonText } from "./reason-kinds";
import { listingChange, packageNameOf, type TreeView } from "./rules";

export type Narrowing = "called-functions" | "called-files" | "loaded-files";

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
  changedDependencyOf: ReadonlyMap<string, string>;
  functionChanges: Map<string, FunctionChange>;
  usePreviousFailures: boolean;
  narrowing: Narrowing;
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
  if (listing !== undefined) return { cause: reasonText({ reason: listing }).text };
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
}): { reason?: Reason } => {
  const change = context.functionChanges.get(filePath);
  if (
    context.narrowing === "loaded-files" ||
    change === undefined ||
    change.kind === "outside" ||
    !dependencies.instrumentedFiles.includes(filePath) ||
    dependencies.commands.length > 0
  )
    return { reason: { kind: "read", subject: filePath } };
  const calledIndex = (context.record.calls[testFile][filePath] ?? []).find(
    (index) => context.narrowing === "called-files" || change.indices.has(index),
  );
  return calledIndex === undefined
    ? {}
    : { reason: { kind: "function", subject: `${filePath}#${calledIndex}` } };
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
}): { reason?: Reason } => {
  const tracked = context.recorded.tree.has(filePath) || context.current.tree.has(filePath);
  const { reason } =
    tracked && context.changedFiles.has(filePath)
      ? changedFileReason({ context, testFile, dependencies, filePath })
      : {};
  if (reason !== undefined) return { reason };
  if (Object.hasOwn(context.record.generatedFiles, filePath)) {
    const { cause } = generatedFileChange({ context, filePath, visited: new Set() });
    return cause === undefined
      ? {}
      : { reason: { kind: "generated", subject: `${filePath} <- ${cause}` } };
  }
  if (tracked || filePath.startsWith("node_modules")) return {};
  const { directory } = ownerPackage({ context, filePath });
  const changed = context.changedDependencyOf.get(directory);
  return changed === undefined
    ? {}
    : { reason: { kind: "owner", subject: `${changed} via ${filePath}` } };
};

const firstReason = (checks: Array<() => { reason?: Reason }>): { reason?: Reason } =>
  checks.reduce<{ reason?: Reason }>(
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
}): { reason?: Reason } => {
  const readFiles = dependencies.readFiles;
  return firstReason([
    () => (context.changedFiles.has(testFile) ? { reason: { kind: "self", subject: "" } } : {}),
    () => {
      const directory = [...context.configDirectories].find((configDirectory) =>
        testFile.startsWith(`${configDirectory}/`),
      );
      return directory === undefined ? {} : { reason: { kind: "config", subject: directory } };
    },
    () =>
      context.usePreviousFailures && context.record.failedTests.includes(testFile)
        ? { reason: { kind: "previous-failure", subject: "" } }
        : {},
    () =>
      dependencies.commands.includes(UNRECORDED_SUBPROCESS)
        ? { reason: { kind: "subprocess", subject: "" } }
        : {},
    () => {
      const filePath = readFiles.find((readFile) =>
        context.tsconfigPrefixes.some((prefix) => readFile.startsWith(prefix)),
      );
      return filePath === undefined ? {} : { reason: { kind: "tsconfig", subject: filePath } };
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
      return packageId === undefined ? {} : { reason: { kind: "package", subject: packageId } };
    },
    () => {
      const filePath = readFiles.find((readFile) =>
        [...context.resolveChangedDirectories].some(
          (directory) => directory === "." || readFile.startsWith(`${directory}/`),
        ),
      );
      return filePath === undefined ? {} : { reason: { kind: "resolve", subject: filePath } };
    },
  ]);
};
