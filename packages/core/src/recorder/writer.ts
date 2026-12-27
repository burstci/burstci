import fs from "node:fs";
import path from "node:path";
import { threadId } from "node:worker_threads";
import { coreEnvironment } from "../environment";
import { attempt, type ReportFailure, reportToStandardError, withCleanup } from "../failure";
import type { FunctionMap } from "../functions/function-map";
import type { DependencyKind } from "../record";
import { type PathValue, recordingEntry } from "./entry-path";

const scheduleImmediate = setImmediate;
const FLUSH_THRESHOLD = 2000;
export const FAILURE_FILE_EXTENSION = ".failures";

const sameTests = ({ left, right }: { left: string[]; right: string[] }): boolean =>
  left.join("\n") === right.join("\n");

export const createWriter = ({ directory }: { directory: string }) => {
  const appendFileSync = fs.appendFileSync;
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

  const append = ({
    label,
    filePath,
    text,
    report,
  }: {
    label: string;
    filePath: string;
    text: string;
    report: ReportFailure;
  }) => {
    const result = attempt({ run: () => appendFileSync(filePath, text) });
    if (result.kind === "succeeded") return;
    if (result.code === "ENOENT") {
      state.closed = true;
      return;
    }
    report({ label, message: result.message });
  };

  const reportFailure: ReportFailure = (failure) => {
    if (state.closed || reportedLabels.has(failure.label)) return;
    reportedLabels.add(failure.label);
    append({
      label: "writing a recording failure",
      filePath: failureFile,
      text: `${JSON.stringify(failure)}\n`,
      report: reportToStandardError,
    });
  };
  const seen = new Set<string>();
  const pending = new Set<string>();
  const seenCalls = new Map<string, Set<number>>();
  const pendingCalls = new Map<string, Set<number>>();
  const pendingSourceHashes = new Map<string, string>();
  const pendingFunctionMaps = new Map<string, FunctionMap>();

  const moduleReads: { isModuleRead?: () => boolean } = {};

  const flush = () => {
    if (
      state.closed ||
      [pending, pendingCalls, pendingFunctionMaps, pendingSourceHashes].every(
        ({ size }) => size === 0,
      )
    )
      return;
    const line = `${JSON.stringify({
      tests: state.tests,
      dependencies: [...pending],
      calls: Object.fromEntries(
        [...pendingCalls].map(([filePath, indices]) => [filePath, [...indices]]),
      ),
      functionMaps: Object.fromEntries(pendingFunctionMaps),
      sourceHashes: Object.fromEntries(pendingSourceHashes),
    })}\n`;
    pending.clear();
    pendingCalls.clear();
    pendingFunctionMaps.clear();
    pendingSourceHashes.clear();
    append({
      label: "writing the recording",
      filePath: outputFile,
      text: line,
      report: reportFailure,
    });
  };

  const scheduleFlush = () => {
    if (state.flushScheduled) return;
    state.flushScheduled = true;
    scheduleImmediate(() => {
      state.flushScheduled = false;
      flush();
    }).unref();
  };

  const record = ({ kind, value }: { kind: DependencyKind; value: PathValue }) => {
    const { entry } = recordingEntry({
      kind: kind === "read" && moduleReads.isModuleRead?.() ? "module" : kind,
      value,
    });
    if (state.closed || state.silentDepth > 0 || entry === undefined || seen.has(entry)) return;
    seen.add(entry);
    pending.add(entry);
    if (pending.size > FLUSH_THRESHOLD) flush();
    else scheduleFlush();
  };

  const recordCall = ({ filePath, index }: { filePath: string; index: number }) => {
    const seenIndices = seenCalls.get(filePath);
    if (state.closed || seenIndices?.has(index)) return;
    [seenCalls, pendingCalls].forEach((calls) => {
      calls.set(filePath, (calls.get(filePath) ?? new Set()).add(index));
    });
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

  const recordLoadedSource = ({
    filePath,
    sourceHash,
  }: {
    filePath: string;
    sourceHash: string;
  }) => {
    pendingSourceHashes.set(filePath, sourceHash);
    record({ kind: "load", value: filePath });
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
    seenCalls.clear();
    state.tests = next;
  };

  const followModuleReads = ({ isModuleRead }: { isModuleRead: () => boolean }) => {
    moduleReads.isModuleRead = isModuleRead;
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
    recordLoadedSource,
    silently,
    flush,
    close,
    switchTests,
    followModuleReads,
    reportFailure,
    currentTests: () => state.tests,
  };
};

export type Writer = ReturnType<typeof createWriter>;
