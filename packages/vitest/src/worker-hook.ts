import type { RecorderHandle } from "@burstci/core/recorder-handle";
import { installWorkerStateHooks } from "./worker-state-hooks";

export const start = ({ recorder }: { recorder: RecorderHandle }) => {
  const hooks = installWorkerStateHooks({
    writer: recorder.writer,
    onWorkerStarted: () => recorder.finishOnSignals(),
  });
  recorder.addFinisher({ finish: hooks.finish });
};
