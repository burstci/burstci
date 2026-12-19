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
import { includesBurstci, inlineProjectSchema, inlineProjects } from "./inline-projects";
import { excludeSkippedTests, listExcludePatterns, testConfig } from "./test-config";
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
  versionCheck?: Promise<{ supported: boolean }>;
};

const state: SharedState = { configDependencies: new Set(), finished: false };

const finishedTestModules = ({
  vitest,
}: {
  vitest?: Vitest;
}): { modules: z.infer<typeof testModuleSchema>[] } => {
  if (vitest === undefined) {
    process.stdout.write(
      "burstci: saving the record without test results (a --reporter option replaced the reporter burstci adds), so failed tests are not run first next time\n",
    );
    return { modules: [] };
  }
  return { modules: z.array(testModuleSchema).parse(vitest.state.getFiles()) };
};

const finish = () => {
  const { plan, recordingDirectory } = state;
  if (state.finished || !plan?.shouldRecord || !recordingDirectory) return;
  state.finished = true;
  const relative = (filePath: string) => path.relative(plan.root, filePath);
  guarded({
    label: "saving the record",
    run: () => {
      const { modules } = finishedTestModules({ vitest: state.vitest });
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
        extraGlobalFiles: [...state.configDependencies],
      });
      process.stdout.write(
        recordedMessage({ root: plan.root, filePath, testCount, unrecordedCount }).message,
      );
    },
    fallback: undefined,
  });
};

const warnUnnarrowed = () => {
  if (state.vitest !== undefined) return;
  process.stdout.write(
    "burstci: projects loaded from their own config files ran every test, because a --reporter option replaced the reporter burstci adds (set reporters in the config instead)\n",
  );
};

const setUp = async ({
  root,
  record,
  modeOption,
}: {
  root: string;
  record: boolean;
  modeOption: ModeOption;
}): Promise<{ plan: Plan }> => {
  const created = createPlan({
    cwd: root,
    projectRoot: root,
    coverWholeFiles: true,
    modeOption,
  }).plan;
  const plan = { ...created, shouldRecord: created.shouldRecord && record };
  reportPlan({ plan });
  state.plan = plan;
  if (!plan.runAll) process.once("exit", warnUnnarrowed);
  if (plan.shouldRecord) {
    process.once("exit", finish);
    const { recordingDirectory, environment } = recordingEnvironment();
    state.recordingDirectory = recordingDirectory;
    applyEnvironment({
      environment: {
        ...environment,
        NODE_OPTIONS: `${environment.NODE_OPTIONS} --import=${workerHookPath}`,
      },
    });
    await importRecorderHere();
    await import(workerHookPath);
  }
  return { plan };
};

const userConfigSchema = z.object({
  root: z.string().optional(),
  test: z
    .object({
      exclude: z.array(z.string()).optional().catch(undefined),
      dir: z.string().optional(),
      reporters: z.custom<string | object>(() => true).optional(),
    })
    .default({}),
});

const resolvedConfigSchema = z.object({
  configFileDependencies: z.array(z.string()).default([]),
});

const configure = ({ vitest }: { vitest: Vitest }) => {
  if (state.vitest) return;
  state.vitest = vitest;
  excludeSkippedTests({ plan: state.plan, vitest });
  vitest.onClose(finish);
};

const optionsSchema = z
  .object({ record: z.boolean().default(true), mode: modeOptionSchema })
  .prefault({});

const burstci = (options: { record?: boolean; mode: Mode }): Plugin => ({
  name: "burstci",
  config: async (config) => {
    state.versionCheck ??= checkVersion();
    const { supported } = await state.versionCheck;
    if (!supported) return {};
    inlineProjects({ config }).projects.forEach((project) => {
      const plugins = inlineProjectSchema.parse(project).plugins ?? [];
      if (!includesBurstci({ plugins }))
        Reflect.set(project, "plugins", [...plugins, burstci(options)]);
    });
    listExcludePatterns({ config });
    const userConfig = userConfigSchema.parse(config);
    const root = path.resolve(userConfig.root ?? process.cwd());
    const isRootConfig = state.setup === undefined;
    const { record, mode: modeOption } = optionsSchema.parse(options);
    state.setup ??= setUp({ root, record, modeOption });
    const { plan } = await state.setup;
    const selection = await testConfig({ plan, root, userTest: userConfig.test });
    const reporters = [
      ...(userConfig.test.reporters === undefined ? ["default"] : []),
      { onInit: (vitest: Vitest) => configure({ vitest }) },
    ];
    return isRootConfig ? { ...selection, test: { ...selection.test, reporters } } : selection;
  },
  configResolved: (config) => {
    resolvedConfigSchema.parse(config).configFileDependencies.forEach((filePath) => {
      state.configDependencies.add(path.resolve(filePath));
    });
  },
  configureVitest: ({ vitest }) => configure({ vitest }),
});

export default burstci;
