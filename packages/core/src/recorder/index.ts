import module from "node:module";
import { fileURLToPath } from "node:url";
import { coreEnvironment } from "../environment";
import { guarded, guardedAsync } from "../failure";
import { CALL_PROBE_NAME } from "../functions/function-map";
import { hideCallProbes } from "../functions/hidden-probes";
import { installChildProcessHooks } from "./child-process-hooks";
import { installFileSystemHooks } from "./fs-hooks";
import { activeRecorder, registerRecorder } from "./handle";
import { installModuleHooks, installWorkerThreadHook } from "./module-hooks";
import { flushOnExit, flushOnSignals } from "./signals";
import { createWriter } from "./writer";

const SET_CURRENT_TESTS_KEY = Symbol.for("burstci.setCurrentTests");

const install = ({ directory }: { directory: string }) => {
  const recorderPath = fileURLToPath(import.meta.url);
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
  registerRecorder({
    recorder: {
      writer,
      addFinisher: ({ finish: finisher }) => {
        finishers.add(finisher);
      },
      finishOnSignals: () => {
        if (signalsHandled.done) return;
        signalsHandled.done = true;
        flushOnSignals({ finish });
      },
    },
  });
  Reflect.set(globalThis, SET_CURRENT_TESTS_KEY, ({ tests }: { tests: string[] }) => {
    writer.switchTests({ tests });
  });
  Reflect.set(globalThis, CALL_PROBE_NAME, (filePath: string, index: number) => {
    writer.recordCall({ filePath, index });
  });
  hideCallProbes();
  flushOnExit({ finish });
  installFileSystemHooks({ writer });
  installModuleHooks({ writer });
  installChildProcessHooks({ writer, recorderPath, directory });
  installWorkerThreadHook({ writer, directory });
  module.syncBuiltinESMExports();
};

const { BURSTCI_RECORDING_DIRECTORY: directory, BURSTCI_RECORDER_HOOK: hook } =
  coreEnvironment.read().values;
if (directory && !activeRecorder().recorder) {
  if (hook)
    await guardedAsync({
      label: "loading the recorder hook",
      run: () => import(hook),
      fallback: undefined,
    });
  guarded({
    label: "installing the recorder",
    run: () => install({ directory }),
    fallback: undefined,
  });
}
