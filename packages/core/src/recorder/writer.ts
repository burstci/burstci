import { coreEnvironment } from "../environment";
import { withCleanup } from "../failure";
import type { FunctionMap } from "../functions/function-map";
import type { DependencyKind } from "../record";
import { createCallLog } from "./call-log";
import { type PathValue, recordingEntry } from "./entry-path";
import { createOutput } from "./output";

const scheduleImmediate = setImmediate;
const FLUSH_THRESHOLD = 2000;

const sameTests = ({ left, right }: { left: string[]; right: string[] }): boolean =>
  left.join("\n") === right.join("\n");

export const createWriter = ({ directory }: { directory: string }) => {
  const output = createOutput({ directory });
  const inheritedTests = coreEnvironment.read().values.BURSTCI_CURRENT_TESTS?.split("\n") ?? [];
  const state = {
    tests: [...inheritedTests],
    flushScheduled: false,
    silentDepth: 0,
  };

  const seen = new Set<string>();
  const loadedFiles = new Set<string>();
  const pending = new Set<string>();
  const callLog = createCallLog();
  const pendingSourceHashes = new Map<string, string>();
  const pendingFunctionMaps = new Map<string, FunctionMap>();

  const modules: { isModuleRead?: () => boolean } = {};

  const flush = () => {
    if (
      output.isClosed() ||
      [pending, callLog.pending, pendingFunctionMaps, pendingSourceHashes].every(
        ({ size }) => size === 0,
      )
    )
      return;
    const { calls, ofEveryTest } = callLog.take();
    const lines = [
      ...(ofEveryTest ? [{ tests: [], dependencies: [], calls }] : []),
      {
        tests: state.tests,
        dependencies: [...pending],
        calls: ofEveryTest ? {} : calls,
        functionMaps: Object.fromEntries(pendingFunctionMaps),
        sourceHashes: Object.fromEntries(pendingSourceHashes),
      },
    ];
    pending.clear();
    pendingFunctionMaps.clear();
    pendingSourceHashes.clear();
    output.write({ text: lines.map((line) => `${JSON.stringify(line)}\n`).join("") });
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
    if (output.isClosed() || state.silentDepth > 0) return;
    const { entry: plainEntry } = recordingEntry({ kind, value });
    const { entry: moduleEntry } =
      kind === "read" && modules.isModuleRead
        ? recordingEntry({ kind: "module", value })
        : { entry: plainEntry };
    if ([plainEntry, moduleEntry].every((entry) => entry === undefined || seen.has(entry))) return;
    const isModule = plainEntry !== moduleEntry && modules.isModuleRead?.() === true;
    const entry = isModule ? moduleEntry : plainEntry;
    if (entry === undefined || seen.has(entry)) return;
    seen.add(entry);
    pending.add(entry);
    if (pending.size > FLUSH_THRESHOLD) flush();
    else scheduleFlush();
  };

  const recordCall = ({ filePath, index }: { filePath: string; index: number }) => {
    if (output.isClosed() || !callLog.add({ filePath, index }).added) return;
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
    loadedFiles.add(filePath);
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

  const endTest = () => {
    flush();
    callLog.leaveTests();
  };

  const switchTests = ({ tests, beforeSwitch }: { tests: string[]; beforeSwitch?: () => void }) => {
    const next = [...new Set([...inheritedTests, ...tests.filter((test) => test !== "")])];
    const sameAsBefore = sameTests({ left: next, right: state.tests });
    if (!sameAsBefore) beforeSwitch?.();
    if (!sameAsBefore || callLog.isBetweenTests()) flush();
    callLog.enterTests({ sameAsBefore });
    state.tests = next;
  };

  const countLoadedAsWhole = ({ reason }: { reason: string }) => {
    flush();
    loadedFiles.forEach((filePath) => {
      pendingSourceHashes.set(filePath, reason);
    });
    flush();
  };

  const leaveModulesTo = ({ isModuleRead }: { isModuleRead: () => boolean }) => {
    modules.isModuleRead = isModuleRead;
  };

  const close = () => {
    flush();
    output.close();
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
    endTest,
    countLoadedAsWhole,
    leaveModulesTo,
    instrumentsModules: () => modules.isModuleRead === undefined,
    reportFailure: output.reportFailure,
    currentTests: () => state.tests,
  };
};

export type Writer = ReturnType<typeof createWriter>;
