import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  createPlan,
  guarded,
  type ModeOption,
  recorderPath,
  recordingEnvironment,
  reportPlan,
} from "@burstci/core";
import {
  type PlaywrightState,
  parseState,
  playwrightEnvironment,
  SERVER_MARK,
} from "./playwright-state";

const fallbackState = ({ configDirectory }: { configDirectory: string }): PlaywrightState => ({
  root: configDirectory,
  project: "",
  mode: "all",
  runAll: true,
  shouldRecord: false,
  reason: "could not decide",
  selectedTests: [],
  skippedTests: [],
  changedFiles: [],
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
  const state: PlaywrightState = {
    ...plan,
    recordingDirectory: recording?.recordingDirectory,
    recorderOptions: recording ? `--import=${recorderPath}` : undefined,
    configDirectory,
  };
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
  if (!state.shouldRecord || !state.recordingDirectory || !state.recorderOptions) return;
  const workerHook = pathToFileURL(path.join(__dirname, "worker-hook.js")).href;
  const { values } = playwrightEnvironment.read();
  playwrightEnvironment.write({
    values: {
      NODE_OPTIONS: `${values.NODE_OPTIONS} --import=${workerHook} ${state.recorderOptions}`.trim(),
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
  const saved = parseState({
    text: playwrightEnvironment.read().values.BURSTCI_PLAYWRIGHT_PLAN,
  });
  if (saved.state) return { state: saved.state };
  const { state } = planHere({ configDirectory, modeOption });
  prepareRecording({ state });
  playwrightEnvironment.write({ values: { BURSTCI_PLAYWRIGHT_PLAN: JSON.stringify(state) } });
  return { state };
};
