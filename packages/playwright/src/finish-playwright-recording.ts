import fs from "node:fs";
import path from "node:path";
import { collectRecording, finishRecording, recordedMessage, snapshotTree } from "@burstci/core";
import { browserFilesByTest } from "./browser-files";
import type { PlaywrightState } from "./playwright-state";
import { rewriteRecording } from "./rewrite-recording";
import { unreadFiles } from "./unread-files";

export type FinishedTest = { file: string; project: string; failed: boolean };

const dependentProjects = ({
  project,
  dependents,
  visited,
}: {
  project: string;
  dependents: Map<string, string[]>;
  visited: Set<string>;
}): Set<string> => {
  const unvisited = (dependents.get(project) ?? []).filter((dependent) => !visited.has(dependent));
  return unvisited.reduce(
    (reached, dependent) => dependentProjects({ project: dependent, dependents, visited: reached }),
    new Set([...visited, ...unvisited]),
  );
};

const extraTargetsOf = ({
  tests,
  dependents,
}: {
  tests: FinishedTest[];
  dependents: Map<string, string[]>;
}): { extraTargets: Map<string, string[]> } => {
  const filesOfProject = (project: string) =>
    tests.filter((test) => test.project === project).map((test) => test.file);
  const entries = tests.flatMap((test) => {
    const reached = dependentProjects({ project: test.project, dependents, visited: new Set() });
    return [...reached].flatMap(filesOfProject).map((file) => [test.file, file] as const);
  });
  const files = [...new Set(entries.map(([file]) => file))];
  return {
    extraTargets: new Map(
      files.map((file) => [
        file,
        [...new Set(entries.filter(([source]) => source === file).map(([, target]) => target))],
      ]),
    ),
  };
};

export const finishPlaywrightRecording = ({
  state,
  recordingDirectory,
  tests,
  dependents,
  durationsMs,
  ranPartOfFiles,
}: {
  state: PlaywrightState;
  recordingDirectory: string;
  tests: FinishedTest[];
  dependents: Map<string, string[]>;
  durationsMs: Record<string, number>;
  ranPartOfFiles: boolean;
}) => {
  const { extraTargets } = extraTargetsOf({ tests, dependents });
  const allTestFiles = [...new Set(tests.map((test) => test.file))];
  const { serverReads } = rewriteRecording({
    directory: recordingDirectory,
    allTestFiles,
    extraTargets,
  });
  const scriptsDirectory = path.join(recordingDirectory, "playwright-scripts");
  const { filesByTest, unresolved } = browserFilesByTest({
    scriptsDirectory,
    root: state.root,
    configDirectory: state.configDirectory,
    serverReads,
  });
  [...filesByTest].forEach(([test, files], index) => {
    fs.writeFileSync(
      path.join(recordingDirectory, `playwright-browser-${index}.jsonl`),
      `${JSON.stringify({ tests: [test, ...(extraTargets.get(test) ?? [])], dependencies: [...files].map((file) => `read:${file}`) })}\n`,
    );
  });
  fs.rmSync(scriptsDirectory, { recursive: true, force: true });
  if (unresolved.length > 0)
    process.stdout.write(
      `burstci: ${unresolved.length} scripts have no known source file (emit sourcemaps to narrow them down): ${unresolved.slice(0, 3).join(", ")}\n`,
    );
  const collected = collectRecording({ directory: recordingDirectory, root: state.root });
  const { files: unread } = unreadFiles({
    tree: snapshotTree({ root: state.root }).tree,
    collected,
    root: state.root,
  });
  const { filePath, testCount, unrecordedCount } = finishRecording({
    root: state.root,
    project: state.project,
    recordingDirectory,
    failedTests: [
      ...new Set(
        tests.filter((test) => test.failed).map((test) => path.relative(state.root, test.file)),
      ),
    ],
    durationsMs,
    ranPartOfFiles,
    extraGlobalFiles: unread,
  });
  process.stdout.write(
    recordedMessage({ root: state.root, filePath, testCount, unrecordedCount }).message,
  );
};
