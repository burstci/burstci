import path from "node:path";
import { fileURLToPath } from "node:url";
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
import { isLoadingProjects, readProjectPaths } from "./project-paths";
import { loadedJestRuntime, wrappedRuntime } from "./runtime-settings";
import {
  type JestConfig,
  jestConfigSchema,
  jestEnvironment,
  jestStateSchema,
} from "./shared-state";
import { wrappedTransforms } from "./transforms";
import { checkVersion } from "./version-check";

type ConfigInput = JestConfig | (() => JestConfig | Promise<JestConfig>);

const escapeRegExp = ({ text }: { text: string }): { escaped: string } => ({
  escaped: text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
});

const STACK_LOCATION = /\(?((?:file:\/\/)?\/[^()]*?):\d+:\d+\)?$/gm;

const callerDirectory = (): { directory: string } => {
  const outside = [...String(new Error().stack).matchAll(STACK_LOCATION)]
    .map(([, location]) => (location.startsWith("file:") ? fileURLToPath(location) : location))
    .filter((file) => !file.startsWith(__dirname));
  return { directory: path.dirname([...outside, path.join(process.cwd(), "jest.config.js")][0]) };
};

const resolveUserConfig = async ({ config }: { config: ConfigInput }) => {
  const resolved = typeof config === "function" ? await config() : config;
  return { userConfig: jestConfigSchema.parse(resolved) };
};

const finalConfigs = new Map<string, JestConfig>();

const savedConfig = () => {
  const text = jestEnvironment.read().values.BURSTCI_JEST_STATE;
  const { value } = parseJson({ text, schema: jestStateSchema });
  return { config: finalConfigs.get(text) ?? value?.config };
};

const optionsSchema = z.object({ mode: modeOptionSchema }).prefault({});

const burstci = (config: ConfigInput, options: { mode: Mode }) => {
  const { directory } = callerDirectory();
  return async (): Promise<JestConfig> => {
    const { userConfig } = await resolveUserConfig({ config });
    if (isLoadingProjects()) return userConfig;
    const saved = savedConfig();
    if (saved.config) return saved.config;
    const root = path.resolve(directory, userConfig.rootDir ?? ".");
    if (!checkVersion().supported) return { ...userConfig, rootDir: root };
    const { mode: modeOption } = optionsSchema.parse(options);
    const { plan } = createPlan({ cwd: root, projectRoot: root, modeOption });
    reportPlan({ plan, testTool: "jest" });
    const recording = plan.shouldRecord
      ? { ...recordingEnvironment(), ...loadedJestRuntime() }
      : undefined;
    const projectSettings = ({ project }: { project: JestConfig }) => {
      const rootDir = path.resolve(directory, project.rootDir ?? userConfig.rootDir ?? ".");
      return {
        ...(plan.runAll
          ? {}
          : {
              testPathIgnorePatterns: [
                ...(project.testPathIgnorePatterns ?? ["/node_modules/"]),
                ...plan.skippedTests.map(
                  (testFile) =>
                    `^${escapeRegExp({ text: path.join(plan.root, testFile) }).escaped}$`,
                ),
              ],
            }),
        ...(recording
          ? {
              ...wrappedRuntime({ project, rootDir, jestRuntime: recording.jestRuntime }),
              ...wrappedTransforms({
                transform: project.transform,
                rootDir,
                recordingDirectory: recording.recordingDirectory,
              }),
            }
          : {}),
      };
    };
    const { projects: projectEntries } = await readProjectPaths({
      projects: userConfig.projects,
      rootDir: root,
    });
    const projects = projectEntries?.map((project) => {
      const parsed = jestConfigSchema.safeParse(project);
      return parsed.success
        ? { ...parsed.data, ...projectSettings({ project: parsed.data }) }
        : project;
    });
    const globalSettings = {
      ...(plan.runAll ? {} : { passWithNoTests: true }),
      ...(recording
        ? {
            reporters: [
              ...(userConfig.reporters ?? ["default"]),
              path.join(__dirname, "reporter.js"),
            ],
          }
        : {}),
      ...(projects ? { projects } : {}),
    };
    const finalConfig = {
      ...userConfig,
      ...projectSettings({ project: userConfig }),
      ...globalSettings,
    };
    if (recording)
      jestEnvironment.write({
        values: {
          BURSTCI_RECORDING_DIRECTORY: recording.recordingDirectory,
          BURSTCI_RECORDER_PATH: recorderPath,
        },
      });
    const state = JSON.stringify({
      root: plan.root,
      project: plan.project,
      shouldRecord: plan.shouldRecord,
      recordingDirectory: recording?.recordingDirectory ?? "",
      config: finalConfig,
    });
    finalConfigs.set(state, finalConfig);
    jestEnvironment.write({ values: { BURSTCI_JEST_STATE: state } });
    return finalConfig;
  };
};

export = burstci;
