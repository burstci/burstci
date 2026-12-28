import { afterAll, beforeEach } from "bun:test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  attempt,
  defineEnvironment,
  guarded,
  type Mode,
  modeOptionSchema,
  reportPlan,
} from "@burstci/core";
import { z } from "zod";
import {
  commandLine,
  runIdentity,
  runsFilesSeparately,
  runsPartOfFiles,
  runsSomeTests,
} from "./command-line";
import { coverageRequested, createCoverageScope } from "./coverage-scope";
import { createFunctionCoverage } from "./function-coverage";
import { createInstrumentCache } from "./instrument-cache";
import { LOADERS, loaderOf } from "./loader";
import { createBunRecording } from "./recording";
import { planForRun } from "./run-plan";

const TEST_FILE_PATTERN = /[._](test|spec)\.[cm]?[jt]sx?$/;
const SCRIPT_PATTERN = /^(?!.*\/node_modules\/).*\.[cm]?[jt]sx?$/;
const testApiPath = fileURLToPath(new URL("./test-api.js", import.meta.url));
const BUN_TEST_IMPORT = /(from\s*)["']bun:test["']/g;
const HASHBANG = /^#![^\n]*/;
const SKIPPED_TEST_STUB = `import { test } from "bun:test";\ntest.skip("burstci: skipped because nothing it reads changed", () => {});\n`;

const bunEnvironment = defineEnvironment({
  shape: { BURSTCI_BUN_REPORTED: z.literal("1").optional() },
});

const BUN_NARROWING_COVERAGE = ">=1.4.0";

const optionsSchema = z.object({ mode: modeOptionSchema }).prefault({});

const resolvedImports = ({
  file,
  source,
  transpilers,
}: {
  file: string;
  source: string;
  transpilers: Map<string, Bun.Transpiler> | undefined;
}): { imports: string[] } => {
  const transpiler = transpilers?.get(loaderOf({ file }).loader);
  if (!transpiler) return { imports: [] };
  const imports = guarded({
    label: `scanning the imports of ${file}`,
    run: () => transpiler.scanImports(source.replace(HASHBANG, "")),
    fallback: [],
  });
  return {
    imports: imports.flatMap((imported) => {
      const resolved = attempt({ run: () => Bun.resolveSync(imported.path, path.dirname(file)) });
      return resolved.kind === "succeeded" ? [resolved.value] : [];
    }),
  };
};

const burstci = async (options: { mode: Mode }) => {
  const { mode: modeOption } = optionsSchema.parse(options);
  const readSource = Bun.file.bind(Bun);
  const cwd = process.cwd();
  const { argv } = commandLine();
  const { separately } = runsFilesSeparately({ argv });
  const {
    enabled: coverageEnabled,
    functionsThreshold,
    ignoredPatterns,
  } = coverageRequested({ cwd, argv });
  const coverageRunsAll =
    modeOption.mode === "select" &&
    coverageEnabled &&
    !Bun.semver.satisfies(Bun.version, BUN_NARROWING_COVERAGE);
  const { plan, isFirstFile, runDirectory } = planForRun({
    cwd,
    identity: runIdentity({ argv }).identity,
    narrowing: coverageEnabled ? "called-files" : "called-functions",
    modeOption: coverageRunsAll
      ? { mode: "all", problem: "selecting tests with --coverage needs bun 1.4 or later" }
      : modeOption,
  });
  const { partial } = runsSomeTests({ argv });
  const instrumentCache = createInstrumentCache({ runDirectory });
  if (isFirstFile && !bunEnvironment.read().values.BURSTCI_BUN_REPORTED) {
    bunEnvironment.write({ values: { BURSTCI_BUN_REPORTED: "1" } });
    reportPlan({ plan, testTool: "bun" });
  }
  const skippedFiles = new Set(plan.skippedTests.map((testFile) => path.join(plan.root, testFile)));
  const recording = plan.shouldRecord
    ? createBunRecording({
        plan,
        directory: path.join(runDirectory, "recording"),
        runDirectory,
        separately,
        ranPartOfFiles: runsPartOfFiles({ argv }).partOfFiles,
        instrumentSource: instrumentCache.instrument,
      })
    : undefined;
  if (recording && separately && isFirstFile)
    process.stdout.write(
      "burstci: recording the dependencies of each test file; the record is saved after every file\n",
    );
  const transpilers = recording
    ? new Map(Object.values(LOADERS).map((loader) => [loader, new Bun.Transpiler({ loader })]))
    : undefined;
  const coverageScope = createCoverageScope({ plan, enabled: coverageEnabled });
  const functionCoverage = createFunctionCoverage({
    plan,
    runDirectory,
    instrumentSource: instrumentCache.instrument,
    functionsThreshold: partial ? undefined : functionsThreshold,
    ignoredPatterns,
    cwd,
  });
  if (isFirstFile && partial && functionsThreshold !== undefined && !plan.runAll)
    process.stdout.write(
      "burstci: only some tests run, so unchanged files are not compared with the record\n",
    );

  if (!plan.runAll || recording) {
    Bun.plugin({
      name: "burstci",
      setup: (build) => {
        coverageScope.register({ build });
        build.onLoad({ filter: SCRIPT_PATTERN }, async (loaded) => {
          const file = loaded.path.split("?")[0];
          const source = await readSource(file).text();
          const isTestFile = TEST_FILE_PATTERN.test(file);
          if (!isTestFile) {
            const { contents: instrumented } = functionCoverage.instrument({ file, source });
            const stub = coverageScope.stubOf({ file, source: instrumented });
            if (stub.contents !== undefined) return { contents: stub.contents, loader: "ts" };
            if (instrumented !== source)
              return { contents: instrumented, loader: loaderOf({ file }).loader };
          }
          if (isTestFile) {
            if (skippedFiles.has(file)) return { contents: SKIPPED_TEST_STUB, loader: "ts" };
            functionCoverage.startTest({ file });
            recording?.startTest({ file });
          }
          recording?.addImports({
            file,
            imports: resolvedImports({ file, source, transpilers }).imports,
          });
          const loadedSource = recording ? recording.load({ file, source }).contents : source;
          const contents =
            recording && isTestFile
              ? loadedSource.replace(
                  BUN_TEST_IMPORT,
                  `$1${JSON.stringify(`${testApiPath}?file=${encodeURIComponent(file)}`)}`,
                )
              : loadedSource;
          return { contents, loader: loaderOf({ file }).loader };
        });
      },
    });
  }

  if (recording) {
    beforeEach(recording.startRunning);
    afterAll(recording.finish);
  } else if (functionsThreshold !== undefined && !partial && !plan.runAll) {
    afterAll(functionCoverage.finish);
  }
};

export default burstci;
