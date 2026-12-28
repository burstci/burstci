import fs from "node:fs";
import path from "node:path";
import { guarded } from "../failure";
import { changedFunctions, type FunctionChange } from "../functions/changed-functions";
import { directoryEntries } from "../git";
import type { RecordData } from "../record";
import { type Snapshot, TSCONFIG_PATTERN } from "../snapshot";
import { ancestorDirectories, packageDirectoriesOf } from "./directories";
import { changedLocalDependencies } from "./local-dependencies";
import { type Narrowing, reasonToRun, type SelectionContext } from "./per-test";
import type { Reason } from "./reason-kinds";
import {
  CI_CONFIG_PATTERN,
  packageChanges,
  parentDirectory,
  TEST_FILE_PATTERN,
  TEST_TOOL_CONFIG_PATTERN,
  tsconfigDirectories,
} from "./rules";

type Changes = { changedFiles: Set<string>; changedPackageNames: Set<string> };

export type Selection =
  | ({ runAll: true; reason: string } & Changes)
  | ({ runAll: false; tests: Map<string, Reason> } & Changes);

const mainProcessOnlyFiles = ({ record }: { record: RecordData }): { files: Set<string> } => {
  const readByTests = new Set(
    Object.values(record.tests).flatMap((dependencies) => dependencies.readFiles),
  );
  return {
    files: new Set(
      record.global.readFiles.filter(
        (filePath) =>
          Object.hasOwn(record.tree, filePath) &&
          !readByTests.has(filePath) &&
          !Object.hasOwn(record.tests, filePath) &&
          !filePath.endsWith("package.json") &&
          !TSCONFIG_PATTERN.test(filePath) &&
          !TEST_TOOL_CONFIG_PATTERN.test(filePath),
      ),
    ),
  };
};

const runAllReason = ({
  changedFiles,
  mainProcessFiles,
  configDirectories,
}: {
  changedFiles: Set<string>;
  mainProcessFiles: Set<string>;
  configDirectories: Set<string>;
}): { reason?: string } => {
  const sorted = [...changedFiles].sort();
  const ciFile = sorted.find((filePath) => CI_CONFIG_PATTERN.test(filePath));
  if (ciFile !== undefined) return { reason: `ci:${ciFile}` };
  const mainProcessFile = sorted.find((filePath) => mainProcessFiles.has(filePath));
  if (mainProcessFile !== undefined) return { reason: `main-process:${mainProcessFile}` };
  if (!configDirectories.has("")) return {};
  const rootConfig = [...changedFiles].find(
    (filePath) =>
      (TEST_TOOL_CONFIG_PATTERN.test(filePath) || TSCONFIG_PATTERN.test(filePath)) &&
      !filePath.includes("/"),
  );
  return { reason: `config:${rootConfig ?? "tsconfig"}` };
};

const functionChangesOf = ({
  record,
  changedFiles,
  snapshot: { tree: currentTree, readsComments, readsTypes },
  root,
}: {
  record: RecordData;
  changedFiles: Set<string>;
  snapshot: Snapshot;
  root?: string;
}): { functionChanges: Map<string, FunctionChange> } => ({
  functionChanges: new Map(
    [...changedFiles].flatMap((filePath) => {
      const functionMap = record.functionMaps[filePath];
      if (root === undefined || functionMap === undefined || !currentTree.has(filePath)) return [];
      const change = guarded<FunctionChange>({
        label: `comparing the functions of ${filePath}`,
        run: () =>
          changedFunctions({
            functionMap,
            filePath,
            currentText: fs.readFileSync(path.join(root, filePath), "utf8"),
            readsComments,
            readsTypes,
          }).change,
        fallback: { kind: "outside" },
      });
      return [[filePath, change] as const];
    }),
  ),
});

export const selectTests = ({
  record,
  snapshot,
  root,
  usePreviousFailures = true,
  narrowing = "called-functions",
}: {
  record: RecordData;
  snapshot: Snapshot;
  root?: string;
  usePreviousFailures?: boolean;
  narrowing?: Narrowing;
}): { selection: Selection } => {
  const recordedTree = new Map(Object.entries(record.tree));
  const currentTree = snapshot.tree;
  const changedFiles = new Set(
    [...new Set([...recordedTree.keys(), ...currentTree.keys()])].filter(
      (filePath) => recordedTree.get(filePath) !== currentTree.get(filePath),
    ),
  );
  const tsconfigDirectorySet = tsconfigDirectories({
    changedFiles,
    tsconfigTexts: snapshot.tsconfigTexts,
  }).directories;
  const configDirectories = new Set([
    ...[...changedFiles]
      .filter((filePath) => TEST_TOOL_CONFIG_PATTERN.test(filePath))
      .map((filePath) => parentDirectory({ filePath }).directory),
    ...tsconfigDirectorySet,
  ]);
  const packages = packageChanges({ changedFiles, record, snapshot });
  const changes = { changedFiles, changedPackageNames: packages.changedPackageNames };
  const { reason } = runAllReason({
    changedFiles,
    mainProcessFiles: mainProcessOnlyFiles({ record }).files,
    configDirectories,
  });
  if (reason !== undefined) return { selection: { runAll: true, reason, ...changes } };
  const { directories: packageDirectories } = packageDirectoriesOf({ tree: recordedTree });
  const { directories: changedDirectories } = ancestorDirectories({
    files: changedFiles,
    packageDirectories,
  });
  const context: SelectionContext = {
    record,
    recorded: {
      tree: recordedTree,
      directories: directoryEntries({ tree: recordedTree }).directories,
    },
    current: {
      tree: currentTree,
      directories: directoryEntries({ tree: currentTree }).directories,
    },
    changedFiles,
    changedDirectories,
    configDirectories,
    tsconfigPrefixes: [...tsconfigDirectorySet]
      .filter((directory) => directory !== "")
      .map((directory) => `${directory}/`),
    ...packages,
    packageDirectories,
    ...changedLocalDependencies({ links: snapshot.localPackageLinks, changedDirectories }),
    ...functionChangesOf({ record, changedFiles, snapshot, root }),
    usePreviousFailures,
    narrowing,
  };
  const recordedTests = Object.entries(record.tests).flatMap(([testFile, dependencies]) => {
    const { reason: testReason } = reasonToRun({ context, testFile, dependencies });
    return testReason === undefined ? [] : [[testFile, testReason] as const];
  });
  const newTests = [...changedFiles]
    .filter(
      (filePath) =>
        TEST_FILE_PATTERN.test(filePath) &&
        currentTree.has(filePath) &&
        !Object.hasOwn(record.tests, filePath),
    )
    .map((filePath) => [filePath, { kind: "new", subject: "" }] as const);
  return {
    selection: { runAll: false, tests: new Map([...recordedTests, ...newTests]), ...changes },
  };
};
