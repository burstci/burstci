import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  type FunctionMap,
  type Plan,
  recordedMessage,
  reportMissCheck,
  saveRecording,
  UNRECORDED_SUBPROCESS,
} from "@burstci/core";
import { z } from "zod";
import { watchFileReads } from "./file-reads";
import { createFunctionCalls } from "./function-calls";
import { sharedRecordingBase } from "./recording-base";

const shortHash = ({ text, length }: { text: string; length: number }): { hash: string } => ({
  hash: createHash("sha1").update(text).digest("hex").slice(0, length),
});

const FAILED_TESTS_KEY = Symbol.for("burstci.bun.failedTests");

const failedTestsSchema = z.custom<Set<string>>((value) => value instanceof Set);

const failedTestFiles = (): Set<string> =>
  failedTestsSchema.safeParse(Reflect.get(globalThis, FAILED_TESTS_KEY)).data ?? new Set();

export const createBunRecording = ({
  plan,
  directory,
  runDirectory,
  separately,
  ranPartOfFiles,
  instrumentSource,
}: {
  plan: Plan;
  directory: string;
  runDirectory: string;
  separately: boolean;
  ranPartOfFiles: boolean;
  instrumentSource: (input: { file: string; source: string }) => {
    code: string;
    functionMap: FunctionMap;
  };
}) => {
  fs.mkdirSync(directory, { recursive: true });
  const importEdges = new Map<string, string[]>();
  const tests = new Set<string>();
  const current = { test: "", loading: false };
  const loadedByTest = new Map<string, Set<string>>();
  const instrumentedFiles = new Set<string>();
  const functionCalls = createFunctionCalls({
    currentTest: () => current.test,
    instrumentSource,
  });

  const { readsByTest, loadingReadsByTest } = watchFileReads({ current });

  const reachable = ({ file, visited }: { file: string; visited: Set<string> }): Set<string> =>
    visited.has(file)
      ? visited
      : (importEdges.get(file) ?? []).reduce(
          (reached, next) => reachable({ file: next, visited: reached }),
          new Set([...visited, file]),
        );

  const startTest = ({ file }: { file: string }) => {
    current.test = file;
    current.loading = true;
    tests.add(file);
    functionCalls.startTest({ test: file });
  };

  const load = ({ file, source }: { file: string; source: string }) => {
    const loaded = loadedByTest.get(current.test);
    if (loaded) loaded.add(file);
    else loadedByTest.set(current.test, new Set([file]));
    instrumentedFiles.add(file);
    return functionCalls.instrument({ file, source });
  };

  const loadedFilesOf = ({ test }: { test: string }) => ({
    files: new Set([
      ...reachable({ file: test, visited: new Set() }),
      ...(loadedByTest.get("") ?? []),
      ...(loadedByTest.get(test) ?? []),
    ]),
  });

  const addImports = ({ file, imports }: { file: string; imports: string[] }) => {
    importEdges.set(file, imports);
  };

  const readsOf = ({ test }: { test: string }) => {
    const order = [...tests];
    const reachedFiles = loadedFilesOf({ test }).files;
    const inherited = order
      .slice(0, order.indexOf(test))
      .filter((earlier) =>
        [...(loadedByTest.get(earlier) ?? [])].some(
          (file) => file !== earlier && reachedFiles.has(file),
        ),
      )
      .flatMap((earlier) => [...(loadingReadsByTest.get(earlier) ?? [])]);
    return { reads: new Set([...(readsByTest.get(test) ?? []), ...inherited]) };
  };

  const finish = () => {
    functionCalls.stop();
    tests.forEach((test) => {
      const dependencies = [
        ...[...loadedFilesOf({ test }).files].map(
          (file) => `${instrumentedFiles.has(file) ? "load" : "read"}:${file}`,
        ),
        ...readsOf({ test }).reads,
        ...(functionCalls.spawned({ test }).spawned ? [`command:${UNRECORDED_SUBPROCESS}`] : []),
      ];
      const line = {
        tests: [test],
        dependencies,
        calls: functionCalls.callsUpTo({ test }).calls,
      };
      fs.writeFileSync(
        path.join(directory, `bun-${shortHash({ text: test, length: 16 }).hash}.jsonl`),
        `${JSON.stringify(line)}\n`,
      );
    });
    fs.writeFileSync(
      path.join(
        directory,
        `bun-function-maps-${shortHash({ text: [...tests].join("\n"), length: 16 }).hash}.jsonl`,
      ),
      `${JSON.stringify({ tests: [], dependencies: [], functionMaps: functionCalls.functionMaps() })}\n`,
    );
    const copied = fs.mkdtempSync(path.join(path.dirname(directory), "copy-"));
    fs.readdirSync(directory).forEach((fileName) => {
      fs.copyFileSync(path.join(directory, fileName), path.join(copied, fileName));
    });
    const failedTests = [...failedTestFiles()].map((file) => path.relative(plan.root, file));
    const { filePath, testCount, unrecordedCount, missCheck, totals } = saveRecording({
      root: plan.root,
      project: plan.project,
      recordingDirectory: copied,
      failedTests,
      durationsMs: {},
      ranPartOfFiles,
      base: sharedRecordingBase({ root: plan.root, project: plan.project, runDirectory }).base,
    });
    if (!separately) {
      reportMissCheck({ missCheck, totals });
      process.stdout.write(
        recordedMessage({ root: plan.root, filePath, testCount, unrecordedCount }).message,
      );
      return;
    }
    const missedHere = missCheck.checked
      ? missCheck.missedTests.filter((test) => tests.has(path.join(plan.root, test)))
      : [];
    missedHere.forEach((test) => {
      process.stderr.write(`burstci check: ${test} failed and select would have missed it\n`);
    });
  };

  const startRunning = () => {
    current.loading = false;
  };

  return { startTest, startRunning, addImports, load, finish };
};
