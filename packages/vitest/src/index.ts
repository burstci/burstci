import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyEnvironment,
  createPlan,
  finishRecording,
  guarded,
  importRecorderHere,
  type Plan,
  recordedMessage,
  recordingEnvironment,
  reportPlan,
} from "@burstci/core";
import type { Plugin } from "vitest/config";
import type { Vitest } from "vitest/node";
import { z } from "zod";

const workerHookPath = fileURLToPath(new URL("./worker-hook.js", import.meta.url));
const GLOB_SPECIAL_CHARACTERS = /[()[\]{}*?!+@]/g;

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

const escapeGlob = ({ pattern }: { pattern: string }): { escaped: string } => ({
  escaped: pattern.replace(GLOB_SPECIAL_CHARACTERS, "\\$&"),
});

const vitestSchema = z.custom<Vitest>((value) => value instanceof Object);

const finishedTestModules = ({
  vitest,
}: {
  vitest?: Vitest;
}): { modules: z.infer<typeof testModuleSchema>[] } => ({
  modules: z.array(testModuleSchema).parse(vitestSchema.parse(vitest).state.getFiles()),
});

const finish = () => {
  const { plan, recordingDirectory } = state;
  if (state.finished || !plan?.shouldRecord || !recordingDirectory) return;
  state.finished = true;
  const relative = (filePath: string) => path.relative(plan.root, filePath);
  guarded({
    label: "saving the record",
    run: () => {
      const { modules } = finishedTestModules({ vitest: state.vitest });
      const { filePath, testCount } = finishRecording({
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
      process.stdout.write(recordedMessage({ root: plan.root, filePath, testCount }).message);
    },
    fallback: undefined,
  });
};

const setUp = async ({
  root,
  record,
}: {
  root: string;
  record: boolean;
}): Promise<{ plan: Plan }> => {
  const created = createPlan({ cwd: root, projectRoot: root, coverWholeFiles: true }).plan;
  const plan = { ...created, shouldRecord: created.shouldRecord && record };
  reportPlan({ plan });
  state.plan = plan;
  if (plan.shouldRecord) {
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

const testConfig = async ({
  plan,
  root,
  userTest,
}: {
  plan: Plan;
  root: string;
  userTest: { exclude?: string[]; dir?: string };
}) => {
  if (plan.runAll) return {};
  const { configDefaults } = await import("vitest/config");
  const testDirectory = path.resolve(root, userTest.dir ?? "");
  const skipped = plan.skippedTests.map(
    (testFile) =>
      escapeGlob({ pattern: path.relative(testDirectory, path.join(plan.root, testFile)) }).escaped,
  );
  const changedFiles = plan.changedFiles.map((filePath) => path.join(plan.root, filePath));
  return {
    test: {
      exclude: [...(userTest.exclude ?? configDefaults.exclude), ...skipped],
      passWithNoTests: true,
      coverage: { changed: plan.recordCommitSha },
      experimental: { vcsProvider: { findChangedFiles: async () => changedFiles } },
    },
  };
};

const userConfigSchema = z.object({
  root: z.string().optional(),
  test: z
    .object({ exclude: z.array(z.string()).optional(), dir: z.string().optional() })
    .default({}),
});

const pluginEntrySchema = z.custom<object | boolean | null | undefined>(() => true);
const inlineProjectSchema = z.looseObject({ plugins: z.array(pluginEntrySchema).optional() });
const projectsConfigSchema = z.object({
  test: z.object({ projects: z.array(pluginEntrySchema).default([]) }).default({ projects: [] }),
});
const burstciPluginSchema = z.object({ name: z.literal("burstci") });

const inlineProjects = ({ config }: { config: object }): { projects: object[] } => ({
  projects: projectsConfigSchema
    .parse(config)
    .test.projects.filter((entry): entry is object => inlineProjectSchema.safeParse(entry).success),
});

const includesBurstci = ({ plugins }: { plugins: z.infer<typeof pluginEntrySchema>[] }) =>
  plugins
    .flat(Number.POSITIVE_INFINITY)
    .some((plugin) => burstciPluginSchema.safeParse(plugin).success);

const resolvedConfigSchema = z.object({
  configFileDependencies: z.array(z.string()).default([]),
});

const burstci = ({ record = true }: { record?: boolean } = {}): Plugin => ({
  name: "burstci",
  config: async (config) => {
    inlineProjects({ config }).projects.forEach((project) => {
      const plugins = inlineProjectSchema.parse(project).plugins ?? [];
      if (!includesBurstci({ plugins }))
        Reflect.set(project, "plugins", [...plugins, burstci({ record })]);
    });
    const userConfig = userConfigSchema.parse(config);
    const root = path.resolve(userConfig.root ?? process.cwd());
    state.setup ??= setUp({ root, record });
    const { plan } = await state.setup;
    return testConfig({ plan, root, userTest: userConfig.test });
  },
  configResolved: (config) => {
    resolvedConfigSchema.parse(config).configFileDependencies.forEach((filePath) => {
      state.configDependencies.add(path.resolve(filePath));
    });
  },
  configureVitest: ({ vitest }) => {
    if (state.vitest) return;
    state.vitest = vitest;
    vitest.onClose(finish);
  },
});

export default burstci;
