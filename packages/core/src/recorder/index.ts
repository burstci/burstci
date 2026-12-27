import module, { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { coreEnvironment } from "../environment";
import { guarded, guardedAsync } from "../failure";
import { hideCallProbes } from "../functions/hidden-probes";
import { CALL_PROBE_NAME, LOAD_PROBE_NAME } from "../functions/probes";
import { UNRECORDED_SUBPROCESS } from "../record";
import { installChildProcessHooks } from "./child-process-hooks";
import { installFileSystemHooks } from "./fs-hooks";
import { activeRecorder, type RecorderHandle, registerRecorder } from "./handle";
import { installModuleHooks, installWorkerThreadHook } from "./module-hooks";
import { flushOnExit, flushOnSignals } from "./signals";
import { createWriter } from "./writer";

const SET_CURRENT_TESTS_KEY = Symbol.for("burstci.setCurrentTests");
const LATE_RECORDER_KEY = Symbol.for("burstci.lateRecorder");
const late = Reflect.get(globalThis, LATE_RECORDER_KEY) === true;

const install = ({ directory }: { directory: string }) => {
  const writer = createWriter({ directory });
  const finishers = new Set<() => void>();
  const signalsHandled = { done: false };
  const finish = () => {
    finishers.forEach((finisher) => {
      guarded({
        label: "finishing the recording",
        run: finisher,
        fallback: undefined,
        report: writer.reportFailure,
      });
    });
    writer.flush();
  };
  const recorder: RecorderHandle = {
    writer,
    addFinisher: ({ finish: finisher }) => {
      finishers.add(finisher);
    },
    finishOnSignals: () => {
      if (signalsHandled.done) return;
      signalsHandled.done = true;
      flushOnSignals({ finish });
    },
  };
  registerRecorder({ recorder });
  Reflect.set(globalThis, SET_CURRENT_TESTS_KEY, ({ tests }: { tests: string[] }) => {
    writer.switchTests({ tests });
  });
  Reflect.set(globalThis, CALL_PROBE_NAME, (filePath: string, index: number) => {
    writer.recordCall({ filePath, index });
  });
  Reflect.set(globalThis, LOAD_PROBE_NAME, (filePath: string, sourceHash: string) => {
    writer.recordLoadedSource({ filePath, sourceHash });
  });
  hideCallProbes();
  flushOnExit({ finish });
  installFileSystemHooks({ writer });
  installModuleHooks({ writer });
  installChildProcessHooks({ writer, directory });
  installWorkerThreadHook({ writer, directory });
  module.syncBuiltinESMExports();
  return { recorder };
};

const pluginSchema = z.object({
  start: z.custom<(input: { recorder: RecorderHandle }) => void>(
    (value) => typeof value === "function",
  ),
});

const requireModule = ({ file }: { file: string }) => createRequire(import.meta.url)(file);

const {
  BURSTCI_RECORDING_DIRECTORY: directory,
  BURSTCI_RECORDER_HOOK: hook,
  BURSTCI_RECORDER_PLUGIN: plugin,
} = coreEnvironment.read().values;

const startPlugin = ({ recorder, loaded }: { recorder: RecorderHandle; loaded: object }) =>
  pluginSchema.parse(loaded).start({ recorder });

const installNow = ({ directory }: { directory: string }) => {
  if (hook)
    guarded({
      label: "loading the recorder hook",
      run: () => requireModule({ file: hook }),
      fallback: undefined,
    });
  guarded({
    label: "installing the recorder",
    run: () => {
      const { recorder } = install({ directory });
      if (plugin) startPlugin({ recorder, loaded: requireModule({ file: plugin }) });
    },
    fallback: undefined,
  });
};

const installLater = async ({ directory }: { directory: string }) => {
  await guardedAsync({
    label: "installing the recorder",
    run: async () => {
      const { recorder } = install({ directory });
      recorder.writer.record({ kind: "command", value: UNRECORDED_SUBPROCESS });
      if (plugin) startPlugin({ recorder, loaded: await import(pathToFileURL(plugin).href) });
    },
    fallback: undefined,
  });
};

if (directory && !activeRecorder().recorder) {
  if (late) void installLater({ directory });
  else installNow({ directory });
}
