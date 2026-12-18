import path from "node:path";
import { pathToFileURL } from "node:url";
import { createPlan, guarded, recorderPath, recordingEnvironment, reportPlan } from "@burstci/core";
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
  mode,
}: {
  configDirectory: string;
  mode: string | undefined;
}) => {
  const { plan } = createPlan({ cwd: configDirectory, projectRoot: configDirectory, mode });
  reportPlan({ plan, write: (text) => process.stderr.write(`${text}\n`) });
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
  mode,
}: {
  configDirectory: string;
  mode: string | undefined;
}) =>
  guarded({
    label: "deciding which tests to run (running all tests without recording)",
    run: () => stateFromPlan({ configDirectory, mode }),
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
  mode,
}: {
  configDirectory: string;
  mode: string | undefined;
}): { state: PlaywrightState } => {
  const saved = parseState({
    text: playwrightEnvironment.read().values.BURSTCI_PLAYWRIGHT_PLAN,
  });
  if (saved.state) return { state: saved.state };
  const { state } = planHere({ configDirectory, mode });
  prepareRecording({ state });
  playwrightEnvironment.write({ values: { BURSTCI_PLAYWRIGHT_PLAN: JSON.stringify(state) } });
  return { state };
};
