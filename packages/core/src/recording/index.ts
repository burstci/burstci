import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { collectCalls } from "../collect/calls";
import { collectRecording } from "../collect/index";
import { realPathOrSelf } from "../collect/normalize-dependency";
import { coreEnvironment } from "../environment";
import { type Failure, guarded } from "../failure";
import { completeFunctionMaps } from "../functions/complete-function-maps";
import { headCommitSha } from "../git";
import { FORMAT_VERSION, type RecordData } from "../record";
import { activeRecorder } from "../recorder/handle";
import { withRecorder } from "../recorder/node-options";
import { type Snapshot, takeSnapshot } from "../snapshot";
import { loadLatestRecord, saveRecord } from "../store/index";
import { checkMisses, nextTotals, reportMissCheck } from "./miss-check";

const recorderPath = fileURLToPath(new URL("../recorder/index.js", import.meta.url));

export const recordingEnvironment = (): {
  recordingDirectory: string;
  environment: { BURSTCI_RECORDING_DIRECTORY: string; NODE_OPTIONS: string };
} => {
  const recordingDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "burstci-recording-"));
  return {
    recordingDirectory,
    environment: {
      BURSTCI_RECORDING_DIRECTORY: recordingDirectory,
      NODE_OPTIONS: withRecorder({ nodeOptions: coreEnvironment.read().values.NODE_OPTIONS })
        .nodeOptions,
    },
  };
};

export const applyEnvironment = ({
  environment,
}: {
  environment: Parameters<typeof coreEnvironment.write>[0]["values"];
}) => {
  coreEnvironment.write({ values: environment });
};

export const importRecorderHere = async () => {
  await import(recorderPath);
};

const repositoryRelativeFiles = ({ root, files }: { root: string; files: string[] }) => {
  const rootPrefix = `${fs.realpathSync(root)}/`;
  return files
    .map((filePath) => realPathOrSelf({ filePath }).realPath)
    .filter((filePath) => filePath.startsWith(rootPrefix) && !filePath.includes("/node_modules/"))
    .map((filePath) => filePath.slice(rootPrefix.length));
};

export const removeDirectory = ({ directory, label }: { directory: string; label: string }) => {
  guarded({
    label,
    run: () => fs.rmSync(directory, { recursive: true, force: true, maxRetries: 3 }),
    fallback: undefined,
  });
};

const MAXIMUM_REPORTED_FAILURES = 10;

const reportRecordingFailures = ({ failures }: { failures: Failure[] }) => {
  failures.slice(0, MAXIMUM_REPORTED_FAILURES).forEach(({ label, message }) => {
    process.stderr.write(`burstci: recording problem: ${label} failed: ${message}\n`);
  });
  if (failures.length > MAXIMUM_REPORTED_FAILURES)
    process.stderr.write(
      `burstci: ${failures.length - MAXIMUM_REPORTED_FAILURES} more recording problems\n`,
    );
};

type RecordingBase = { snapshot: Snapshot; previous: RecordData | undefined };

export const recordingBase = ({
  root,
  project,
}: {
  root: string;
  project: string;
}): { base: RecordingBase } => {
  const { recorder } = activeRecorder();
  const run = (): { base: RecordingBase } => {
    const loaded = loadLatestRecord({ root, project });
    return {
      base: {
        snapshot: takeSnapshot({ root }).snapshot,
        previous: loaded.kind === "found" ? loaded.record : undefined,
      },
    };
  };
  return recorder ? recorder.writer.silently({ run }) : run();
};

type RecordingResult = {
  root: string;
  project: string;
  recordingDirectory: string;
  failedTests: string[];
  durationsMs: Record<string, number>;
  extraGlobalFiles?: string[];
};

export const saveRecording = ({
  root,
  project,
  recordingDirectory,
  failedTests,
  durationsMs,
  extraGlobalFiles = [],
  base: { snapshot, previous },
}: RecordingResult & { base: RecordingBase }) => {
  const { recorder } = activeRecorder();
  if (recorder?.writer.directory === recordingDirectory) recorder.writer.close();
  const collected = collectRecording({ directory: recordingDirectory, root });
  const { calls, functionMaps: recordedFunctionMaps } = collectCalls({
    directory: recordingDirectory,
    root: realPathOrSelf({ filePath: root }).realPath,
    tests: Object.keys(collected.tests),
  });
  const { functionMaps } = completeFunctionMaps({
    root,
    tests: collected.tests,
    functionMaps: recordedFunctionMaps,
  });
  reportRecordingFailures({ failures: collected.failures });
  const globalReadFiles = [
    ...new Set([
      ...collected.global.readFiles,
      ...repositoryRelativeFiles({ root, files: extraGlobalFiles }),
    ]),
  ].sort();
  const { missCheck } = checkMisses({ previous, snapshot, project, failedTests, root });
  const { totals } = nextTotals({ previous, missCheck });
  const record: RecordData = {
    formatVersion: FORMAT_VERSION,
    commitSha: headCommitSha({ cwd: root }).commitSha,
    createdAt: new Date().toISOString(),
    project,
    tests: collected.tests,
    global: { ...collected.global, readFiles: globalReadFiles },
    generatedFiles: collected.generatedFiles,
    failedTests,
    durationsMs,
    tree: Object.fromEntries(snapshot.tree),
    pnpmVersions: snapshot.pnpmVersions,
    packageJsonResolveFields: snapshot.packageJsonResolveFields,
    tsconfigTexts: snapshot.tsconfigTexts,
    functionMaps,
    calls,
    missCheckTotals: totals,
  };
  const { filePath } = saveRecord({ root, record });
  removeDirectory({
    directory: recordingDirectory,
    label: `removing the recording directory ${recordingDirectory}`,
  });
  const unrecordedCount = Object.keys(durationsMs).filter((test) => !(test in record.tests)).length;
  return {
    filePath,
    testCount: Object.keys(record.tests).length,
    unrecordedCount,
    missCheck,
    totals,
  };
};

export const finishRecording = (
  result: RecordingResult,
): { filePath: string; testCount: number; unrecordedCount: number } => {
  const { filePath, testCount, unrecordedCount, missCheck, totals } = saveRecording({
    ...result,
    base: recordingBase({ root: result.root, project: result.project }).base,
  });
  reportMissCheck({ missCheck, totals });
  return { filePath, testCount, unrecordedCount };
};

export const recordedMessage = ({
  root,
  filePath,
  testCount,
  unrecordedCount,
}: {
  root: string;
  filePath: string;
  testCount: number;
  unrecordedCount: number;
}): { message: string } => ({
  message: `burstci: recorded dependencies of ${testCount} test files (${path.relative(root, filePath)})${
    unrecordedCount > 0
      ? `; ${unrecordedCount} test files ran without being recorded, so they run every time`
      : ""
  }\n`,
});
