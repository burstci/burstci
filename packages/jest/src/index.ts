import path from "node:path";
import {
  createPlan,
  type Mode,
  modeOptionSchema,
  parseJson,
  recorderPath,
  recordingEnvironment,
  reportPlan,
} from "@burstci/core";
import { z } from "zod";
import {
  type JestConfig,
  jestConfigSchema,
  jestEnvironment,
  jestStateSchema,
} from "./shared-state";

type ConfigInput = JestConfig | (() => JestConfig | Promise<JestConfig>);

const escapeRegExp = ({ text }: { text: string }): { escaped: string } => ({
  escaped: text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
});

const resolveUserConfig = async ({ config }: { config: ConfigInput }) => {
  const resolved = typeof config === "function" ? await config() : config;
  return { userConfig: jestConfigSchema.parse(resolved) };
};

const savedConfig = () => {
  const { value } = parseJson({
    text: jestEnvironment.read().values.BURSTCI_JEST_STATE,
    schema: jestStateSchema,
  });
  return { config: value?.config };
};

const optionsSchema = z.object({ mode: modeOptionSchema }).prefault({});

const burstci = (config: ConfigInput, options: { mode: Mode }) => async (): Promise<JestConfig> => {
  const { userConfig } = await resolveUserConfig({ config });
  const saved = savedConfig();
  if (saved.config) return saved.config;
  const root = path.resolve(userConfig.rootDir ?? process.cwd());
  const { mode: modeOption } = optionsSchema.parse(options);
  const { plan } = createPlan({ cwd: root, projectRoot: root, modeOption });
  reportPlan({ plan, testTool: "jest" });
  const selection = plan.runAll
    ? {}
    : {
        testPathIgnorePatterns: [
          ...(userConfig.testPathIgnorePatterns ?? ["/node_modules/"]),
          ...plan.skippedTests.map(
            (testFile) => `^${escapeRegExp({ text: path.join(plan.root, testFile) }).escaped}$`,
          ),
        ],
        passWithNoTests: true,
      };
  const recording = plan.shouldRecord ? recordingEnvironment() : undefined;
  const recordingConfig = recording
    ? {
        testEnvironment: path.join(__dirname, "environment.js"),
        testEnvironmentOptions: {
          ...userConfig.testEnvironmentOptions,
          burstciBaseEnvironment: userConfig.testEnvironment ?? "node",
        },
        reporters: [...(userConfig.reporters ?? ["default"]), path.join(__dirname, "reporter.js")],
      }
    : {};
  const finalConfig = { ...userConfig, ...selection, ...recordingConfig };
  if (recording)
    jestEnvironment.write({
      values: {
        BURSTCI_RECORDING_DIRECTORY: recording.recordingDirectory,
        BURSTCI_RECORDER_PATH: recorderPath,
      },
    });
  jestEnvironment.write({
    values: {
      BURSTCI_JEST_STATE: JSON.stringify({
        root: plan.root,
        project: plan.project,
        shouldRecord: plan.shouldRecord,
        recordingDirectory: recording?.recordingDirectory ?? "",
        config: finalConfig,
      }),
    },
  });
  return finalConfig;
};

export = burstci;
