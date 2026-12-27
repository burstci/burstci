import path from "node:path";
import {
  createPlan,
  guarded,
  type ModeOption,
  recordingEnvironment,
  reportPlan,
  withRecorder,
} from "@burstci/core";
import { activeRecorder } from "@burstci/core/recorder-handle";
import {
  type PlaywrightState,
  playwrightEnvironment,
  playwrightStateSchema,
  SERVER_MARK,
} from "./playwright-state";
import { startProbes } from "./start-probes";
import { savedState, saveState } from "./state-file";

const fallbackState = ({ configDirectory }: { configDirectory: string }): PlaywrightState => ({
  root: configDirectory,
  project: "",
  mode: "all",
  runAll: true,
  shouldRecord: false,
  reason: "could not decide",
  skippedTests: [],
  configDirectory,
});

const stateFromPlan = ({
  configDirectory,
  modeOption,
}: {
  configDirectory: string;
  modeOption: ModeOption;
}) => {
  const { plan } = createPlan({ cwd: configDirectory, projectRoot: configDirectory, modeOption });
  reportPlan({ plan, testTool: "playwright", write: (text) => process.stderr.write(`${text}\n`) });
  const recording = plan.shouldRecord ? recordingEnvironment() : undefined;
  const state = playwrightStateSchema.parse({
    ...plan,
    recordingDirectory: recording?.recordingDirectory,
    configDirectory,
  });
  return { state };
};

const planHere = ({
  configDirectory,
  modeOption,
}: {
  configDirectory: string;
  modeOption: ModeOption;
}) =>
  guarded({
    label: "deciding which tests to run (running all tests without recording)",
    run: () => stateFromPlan({ configDirectory, modeOption }),
    fallback: { state: fallbackState({ configDirectory }) },
  });

const prepareRecording = ({ state }: { state: PlaywrightState }) => {
  if (!state.shouldRecord || !state.recordingDirectory) return;
  const workerHook = path.join(__dirname, "worker-hook.js");
  const { values } = playwrightEnvironment.read();
  const { variables } = startProbes({ directory: state.recordingDirectory, root: state.root });
  playwrightEnvironment.write({
    values: {
      ...variables,
      NODE_OPTIONS: withRecorder({ nodeOptions: values.NODE_OPTIONS }).nodeOptions,
      BURSTCI_RECORDER_HOOK: workerHook,
      BURSTCI_RECORDING_DIRECTORY: state.recordingDirectory,
      BURSTCI_CURRENT_TESTS: SERVER_MARK,
      BURSTCI_REPOSITORY_ROOT: state.root,
    },
  });
};

export const decide = ({
  configDirectory,
  modeOption,
}: {
  configDirectory: string;
  modeOption: ModeOption;
}): { state: PlaywrightState } => {
  const saved = savedState();
  if (saved.state) {
    activeRecorder().recorder?.writer.countLoadedAsWhole({ reason: "loaded by the config" });
    return { state: saved.state };
  }
  const { state } = planHere({ configDirectory, modeOption });
  prepareRecording({ state });
  saveState({ state });
  return { state };
};
