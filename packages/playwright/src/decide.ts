import fs from "node:fs";
import path from "node:path";
import {
  createPlan,
  guarded,
  type ModeOption,
  recordingEnvironment,
  reportPlan,
  withRecorder,
} from "@burstci/core";
import {
  type PlaywrightState,
  playwrightEnvironment,
  playwrightStateSchema,
  SERVER_MARK,
} from "./playwright-state";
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
  const plugin = path.join(state.recordingDirectory, "probe-plugin.js");
  fs.writeFileSync(
    plugin,
    `module.exports = require(${JSON.stringify(path.join(__dirname, "probe-plugin.js"))});\n`,
  );
  require(plugin);
  playwrightEnvironment.write({
    values: {
      ...(values.PW_TEST_SOURCE_TRANSFORM
        ? {}
        : { PW_TEST_SOURCE_TRANSFORM: plugin, PW_TEST_SOURCE_TRANSFORM_SCOPE: state.root }),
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
  if (saved.state) return { state: saved.state };
  const { state } = planHere({ configDirectory, modeOption });
  prepareRecording({ state });
  saveState({ state });
  return { state };
};
