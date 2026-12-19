import fs from "node:fs";
import path from "node:path";
import { threadId } from "node:worker_threads";
import { coreEnvironment } from "../environment";
import { guarded, type ReportFailure, withCleanup } from "../failure";
import type { FunctionMap } from "../functions/function-map";
import type { DependencyKind } from "../record";
import { type PathValue, recordingEntry } from "./entry-path";

const FLUSH_THRESHOLD = 2000;
export const FAILURE_FILE_EXTENSION = ".failures";

const sameTests = ({ left, right }: { left: string[]; right: string[] }): boolean =>
  left.join("\n") === right.join("\n");

export const createWriter = ({ directory }: { directory: string }) => {
  const appendFileSync = fs.appendFileSync;
  const existsSync = fs.existsSync;
  fs.mkdirSync(directory, { recursive: true });
  const outputFile = path.join(directory, `${process.pid}-${threadId}.jsonl`);
  const failureFile = path.join(directory, `${process.pid}-${threadId}${FAILURE_FILE_EXTENSION}`);
  const reportedLabels = new Set<string>();

  const inheritedTests = coreEnvironment.read().values.BURSTCI_CURRENT_TESTS?.split("\n") ?? [];
  const state = {
    tests: [...inheritedTests],
    flushScheduled: false,
    closed: false,
    silentDepth: 0,
  };

  const reportFailure: ReportFailure = (failure) => {
    if (state.closed || reportedLabels.has(failure.label)) return;
    reportedLabels.add(failure.label);
    guarded({
      label: "writing a recording failure",
      run: () => appendFileSync(failureFile, `${JSON.stringify(failure)}\n`),
      fallback: undefined,
    });
  };
  const seen = new Set<string>();
  const pending = new Set<string>();
  const pendingCalls = new Map<string, Set<number>>();
  const pendingFunctionMaps = new Map<string, FunctionMap>();

  const flush = () => {
    if (state.closed || pending.size + pendingCalls.size + pendingFunctionMaps.size === 0) return;
    if (!existsSync(directory)) {
      state.closed = true;
      return;
    }
    const line = `${JSON.stringify({
      tests: state.tests,
      dependencies: [...pending],
      calls: Object.fromEntries(
        [...pendingCalls].map(([filePath, indices]) => [filePath, [...indices]]),
      ),
      functionMaps: Object.fromEntries(pendingFunctionMaps),
    })}\n`;
    pending.clear();
    pendingCalls.clear();
    pendingFunctionMaps.clear();
    guarded({
      label: "writing the recording",
      run: () => appendFileSync(outputFile, line),
      fallback: undefined,
      report: reportFailure,
    });
  };

  const scheduleFlush = () => {
    if (state.flushScheduled) return;
    state.flushScheduled = true;
    setImmediate(() => {
      state.flushScheduled = false;
      flush();
    }).unref();
  };

  const record = ({ kind, value }: { kind: DependencyKind; value: PathValue }) => {
    const { entry } = recordingEntry({ kind, value });
    if (state.closed || state.silentDepth > 0 || entry === undefined || seen.has(entry)) return;
    seen.add(entry);
    pending.add(entry);
    if (pending.size > FLUSH_THRESHOLD) flush();
    else scheduleFlush();
  };

  const recordCall = ({ filePath, index }: { filePath: string; index: number }) => {
    const indices = pendingCalls.get(filePath);
    if (indices?.has(index)) return;
    if (indices) indices.add(index);
    else pendingCalls.set(filePath, new Set([index]));
    scheduleFlush();
  };

  const recordFunctionMap = ({
    filePath,
    functionMap,
  }: {
    filePath: string;
    functionMap: FunctionMap;
  }) => {
    pendingFunctionMaps.set(filePath, functionMap);
    scheduleFlush();
  };

  const silently = <Result>({ run }: { run: () => Result }): Result => {
    state.silentDepth += 1;
    return withCleanup({
      run,
      cleanup: () => {
        state.silentDepth -= 1;
      },
    });
  };

  const switchTests = ({ tests, beforeSwitch }: { tests: string[]; beforeSwitch?: () => void }) => {
    const next = [...new Set([...inheritedTests, ...tests.filter((test) => test !== "")])];
    if (sameTests({ left: next, right: state.tests })) return;
    beforeSwitch?.();
    flush();
    state.tests = next;
  };

  const close = () => {
    flush();
    state.closed = true;
  };

  return {
    directory,
    record,
    recordCall,
    recordFunctionMap,
    silently,
    flush,
    close,
    switchTests,
    reportFailure,
    currentTests: () => state.tests,
  };
};

export type Writer = ReturnType<typeof createWriter>;
