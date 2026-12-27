import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyEnvironment,
  createPlan,
  finishRecording,
  guarded,
  importRecorderHere,
  type Mode,
  type ModeOption,
  modeOptionSchema,
  type Plan,
  recordedMessage,
  recordingEnvironment,
  reportPlan,
} from "@burstci/core";
import type { Plugin } from "vitest/config";
import type { Vitest } from "vitest/node";
import { z } from "zod";
import { withFunctionProbes } from "./function-probes";
import { inlineProjectsWithoutBurstci, PROJECT_PLUGIN_NAME } from "./inline-projects";
import { ranSomeTestsOfFiles } from "./partial-run";
import { separateProbedCache } from "./probed-cache";
import { reporterOnCommandLine, reportersWithInit } from "./reporters";
import { excludeSkippedTests, normalizeExclude, testConfig } from "./test-config";
import { readUserConfig } from "./user-config";
import { checkVersion } from "./version-check";

const workerHookPath = fileURLToPath(new URL("./worker-hook.js", import.meta.url));
const testModuleSchema = z.object({
  filepath: z.string(),
  result: z
    .object({ state: z.string().default(""), duration: z.number().default(0) })
    .default({ state: "", duration: 0 }),
});

type SharedState = {
  plan?: Plan;
  recordingDirectory?: string;
  vitest?: Vitest;
  configDependencies: Set<string>;
  finished: boolean;
  setup?: Promise<{ plan: Plan }>;
};

const state: SharedState = { configDependencies: new Set(), finished: false };
const { supported } = checkVersion();

const finish = () => {
  const { plan, recordingDirectory, vitest } = state;
  if (state.finished || !plan?.shouldRecord || !recordingDirectory) return;
  state.finished = true;
  if (vitest === undefined) return;
  const relative = (filePath: string) => path.relative(plan.root, filePath);
  guarded({
    label: "saving the record",
    run: () => {
      const modules = z.array(testModuleSchema).parse(vitest.state.getFiles());
      const { filePath, testCount, unrecordedCount } = finishRecording({
        root: plan.root,
        project: plan.project,
        recordingDirectory,
        failedTests: modules
          .filter((module) => module.result.state === "fail")
          .map((module) => relative(module.filepath)),
        durationsMs: Object.fromEntries(
          modules.map((module) => [relative(module.filepath), Math.round(module.result.duration)]),
        ),
        wholeFileTests: ranSomeTestsOfFiles({ vitest }).partial
          ? modules.map((module) => relative(module.filepath))
          : [],
        extraGlobalFiles: [...state.configDependencies],
      });
      process.stdout.write(
        recordedMessage({ root: plan.root, filePath, testCount, unrecordedCount }).message,
      );
    },
    fallback: undefined,
  });
};

const reportReplacedReporter = () => {
  const { plan, vitest } = state;
  if (plan === undefined || vitest !== undefined || !reporterOnCommandLine().given) return;
  const effects = [
    ...(plan.runAll ? [] : ["ran every test in projects loaded from their own config files"]),
    ...(plan.shouldRecord ? ["did not save the record"] : []),
  ];
  if (effects.length === 0) return;
  process.stdout.write(
    `burstci: ${effects.join(" and ")}, because a --reporter option replaced the reporter burstci adds (set reporters in the config instead)\n`,
  );
};

const setUp = async ({
  root,
  record,
  mayMeasureCoverage,
  modeOption,
}: {
  root: string;
  record: boolean;
  mayMeasureCoverage: boolean;
  modeOption: ModeOption;
}): Promise<{ plan: Plan }> => {
  const created = createPlan({
    cwd: root,
    projectRoot: root,
    narrowing: mayMeasureCoverage ? "loaded-files" : "called-functions",
    modeOption,
  }).plan;
  const plan = { ...created, shouldRecord: created.shouldRecord && record };
  reportPlan({ plan, testTool: "vitest" });
  state.plan = plan;
  process.once("exit", reportReplacedReporter);
  if (plan.shouldRecord) {
    process.once("exit", finish);
    const { recordingDirectory, environment } = recordingEnvironment();
    state.recordingDirectory = recordingDirectory;
    applyEnvironment({ environment: { ...environment, BURSTCI_RECORDER_PLUGIN: workerHookPath } });
    await importRecorderHere();
  }
  return { plan };
};

const resolvedConfigSchema = z.object({
  configFileDependencies: z.array(z.string()).default([]),
});

const configure = ({ vitest }: { vitest: Vitest }) => {
  if (state.vitest) return;
  state.vitest = vitest;
  excludeSkippedTests({ plan: state.plan, vitest });
  vitest.onClose(finish);
};

const usesVmPool = ({ vitest }: { vitest: Vitest }): boolean =>
  [vitest.config, ...vitest.projects.map(({ config }) => config)].some(({ pool }) =>
    pool.startsWith("vm"),
  );

const addsProbes = (): { adds: boolean } => ({
  adds:
    state.plan?.shouldRecord === true &&
    state.vitest !== undefined &&
    !state.vitest.config.coverage.enabled &&
    !usesVmPool({ vitest: state.vitest }),
});

const optionsSchema = z
  .object({ record: z.boolean().default(true), mode: modeOptionSchema })
  .prefault({});

const burstci = (options: { record?: boolean; mode: Mode }): Plugin => ({
  name: "burstci",
  config: async (config) => {
    if (!supported) return {};
    inlineProjectsWithoutBurstci({ config }).projects.forEach(({ project, plugins }) => {
      Reflect.set(project, "plugins", [
        ...plugins,
        { ...burstci(options), name: PROJECT_PLUGIN_NAME },
      ]);
    });
    normalizeExclude({ config });
    const { root, userTest, mayMeasureCoverage } = readUserConfig({ config });
    const isRootConfig = state.setup === undefined;
    const { record, mode: modeOption } = optionsSchema.parse(options);
    state.setup ??= setUp({
      root,
      record,
      mayMeasureCoverage,
      modeOption,
    });
    const { plan } = await state.setup;
    const selection = await testConfig({ plan, root, userTest });
    if (!isRootConfig) return selection;
    const { reporters } = await reportersWithInit({
      userReporters: config.test?.reporters,
      onInit: (vitest) => configure({ vitest }),
    });
    return { ...selection, test: { ...selection.test, reporters } };
  },
  configResolved: (config) => {
    resolvedConfigSchema.parse(config).configFileDependencies.forEach((filePath) => {
      state.configDependencies.add(path.resolve(filePath));
    });
  },
  configureVitest: (context) => {
    configure({ vitest: context.vitest });
    separateProbedCache({ context, addsProbes: () => addsProbes().adds });
  },
  transform: {
    order: "pre",
    handler: (code, id) => (addsProbes().adds ? withFunctionProbes({ code, id }) : undefined),
  },
});

export default burstci;
