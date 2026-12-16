import { activeRecorder } from "@burstci/core/recorder-handle";
import { installWorkerStateHooks } from "./worker-state-hooks";

const INSTALLED_KEY = Symbol.for("burstci.vitest.worker");

const { recorder } = activeRecorder();
if (recorder && !Reflect.get(globalThis, INSTALLED_KEY)) {
  Reflect.set(globalThis, INSTALLED_KEY, true);
  const hooks = installWorkerStateHooks({
    writer: recorder.writer,
    onWorkerStarted: () => recorder.finishOnSignals(),
  });
  recorder.addFinisher({ finish: hooks.finish });
}
