import { coreEnvironment } from "../environment";
import { withCleanup } from "../failure";
import type { FunctionMap } from "../functions/function-map";
import type { DependencyKind } from "../record";
import { createCallLog } from "./call-log";
import { type PathValue, recordingEntry } from "./entry-path";
import { createOutput } from "./output";

const scheduleImmediate = setImmediate;
const FLUSH_THRESHOLD = 2000;
const LOAD_ENTRY = "load:";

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
    const { callsOfEveryTest, calls } = callLog.take();
    const line = `${callsOfEveryTest}${JSON.stringify({
      tests: state.tests,
      dependencies: [...pending],
      calls,
      functionMaps: Object.fromEntries(pendingFunctionMaps),
      sourceHashes: Object.fromEntries(pendingSourceHashes),
    })}\n`;
    pending.clear();
    pendingFunctionMaps.clear();
    pendingSourceHashes.clear();
    output.write({ text: line });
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
      kind: kind === "read" && modules.isModuleRead?.() ? "module" : kind,
      value,
    });
    if (output.isClosed() || state.silentDepth > 0 || entry === undefined || seen.has(entry))
      return;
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
    callLog.start({ betweenTests: true });
  };

  const switchTests = ({ tests, beforeSwitch }: { tests: string[]; beforeSwitch?: () => void }) => {
    if (callLog.isBetweenTests()) {
      flush();
      callLog.start({ betweenTests: false });
    }
    const next = [...new Set([...inheritedTests, ...tests.filter((test) => test !== "")])];
    if (sameTests({ left: next, right: state.tests })) return;
    beforeSwitch?.();
    flush();
    callLog.start({ betweenTests: false });
    state.tests = next;
  };

  const countLoadedAsWhole = ({ reason }: { reason: string }) => {
    flush();
    [...seen]
      .filter((entry) => entry.startsWith(LOAD_ENTRY))
      .forEach((entry) => {
        pendingSourceHashes.set(entry.slice(LOAD_ENTRY.length), reason);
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
