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
  openProjects: number;
  finished: boolean;
  setup?: Promise<{ plan: Plan }>;
};

const state: SharedState = { configDependencies: new Set(), openProjects: 0, finished: false };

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
  reportPlan({ plan, testTool: "vitest" });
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
  userTest: { exclude?: string[] };
}) => {
  if (plan.runAll) return {};
  const { configDefaults } = await import("vitest/config");
  const skipped = plan.skippedTests.map(
    (testFile) =>
      escapeGlob({ pattern: path.relative(root, path.join(plan.root, testFile)) }).escaped,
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
  test: z.object({ exclude: z.array(z.string()).optional() }).default({}),
});

const resolvedConfigSchema = z.object({
  configFileDependencies: z.array(z.string()).default([]),
});

const optionsSchema = z
  .object({ record: z.boolean().default(true), mode: modeOptionSchema })
  .prefault({});

const burstci = (options: { record?: boolean; mode: Mode }): Plugin => ({
  name: "burstci",
  config: async (config) => {
    const userConfig = userConfigSchema.parse(config);
    state.openProjects += 1;
    const root = path.resolve(userConfig.root ?? process.cwd());
    const { record, mode: modeOption } = optionsSchema.parse(options);
    state.setup ??= setUp({ root, record, modeOption });
    const { plan } = await state.setup;
    return testConfig({ plan, root, userTest: userConfig.test });
  },
  configResolved: (config) => {
    resolvedConfigSchema.parse(config).configFileDependencies.forEach((filePath) => {
      state.configDependencies.add(path.resolve(filePath));
    });
  },
  configureVitest: ({ vitest }) => {
    state.vitest ??= vitest;
  },
  buildEnd: () => {
    state.openProjects -= 1;
    if (state.openProjects <= 0) finish();
  },
});

export default burstci;
