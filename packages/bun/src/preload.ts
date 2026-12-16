import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  attempt,
  defineEnvironment,
  guarded,
  headCommitSha,
  reportPlan,
  storeDirectory,
} from "@burstci/core";
import { z } from "zod";
import { createBunRecording, sharedRecordingDirectory } from "./recording";
import { planForRun } from "./run-plan";

const TEST_FILE_PATTERN = /[._](test|spec)\.[cm]?[jt]sx?$/;
const SCRIPT_PATTERN = /^(?!.*\/node_modules\/).*\.[cm]?[jt]sx?$/;
const testApiPath = fileURLToPath(new URL("./test-api.js", import.meta.url));
const BUN_TEST_IMPORT = /(from\s*)["']bun:test["']/g;
const SKIPPED_TEST_STUB = `import { test } from "bun:test";\ntest.skip("burstci: skipped because nothing it reads changed", () => {});\n`;

const bunEnvironment = defineEnvironment({
  shape: { BURSTCI_BUN_REPORTED: z.string().optional() },
});

const readSource = Bun.file.bind(Bun);
const cwd = process.cwd();
const { plan, isFirstFile } = planForRun({ cwd });
if (isFirstFile && !bunEnvironment.read().values.BURSTCI_BUN_REPORTED) {
  bunEnvironment.write({ values: { BURSTCI_BUN_REPORTED: "1" } });
  reportPlan({ plan });
}
const skippedFiles = new Set(plan.skippedTests.map((testFile) => path.join(plan.root, testFile)));
const recording = plan.shouldRecord
  ? createBunRecording({
      plan,
      directory: sharedRecordingDirectory({
        plan,
        storeDirectory: storeDirectory({ root: plan.root }).directory,
        commitSha: headCommitSha({ cwd: plan.root }).commitSha,
      }).directory,
    })
  : undefined;
const LOADERS = { ts: "ts", tsx: "tsx", jsx: "jsx", js: "js" } as const;
const transpilers = recording
  ? new Map(Object.values(LOADERS).map((loader) => [loader, new Bun.Transpiler({ loader })]))
  : undefined;

const loaderOf = ({
  file,
}: {
  file: string;
}): { loader: (typeof LOADERS)[keyof typeof LOADERS] } => {
  const extension = (file.match(/\.([cm]?[jt]sx?)$/)?.[1] ?? "js").replace(/^[cm]/, "");
  return { loader: Object.hasOwn(LOADERS, extension) ? Reflect.get(LOADERS, extension) : "js" };
};

const resolvedImports = ({
  file,
  source,
}: {
  file: string;
  source: string;
}): { imports: string[] } => {
  const transpiler = transpilers?.get(loaderOf({ file }).loader);
  if (!transpiler) return { imports: [] };
  const imports = guarded({
    label: `scanning the imports of ${file}`,
    run: () => transpiler.scanImports(source),
    fallback: [],
  });
  return {
    imports: imports.flatMap((imported) => {
      const resolved = attempt({ run: () => Bun.resolveSync(imported.path, path.dirname(file)) });
      return resolved.kind === "succeeded" ? [resolved.value] : [];
    }),
  };
};

if (!plan.runAll || recording) {
  Bun.plugin({
    name: "burstci",
    setup: (build) => {
      build.onLoad({ filter: SCRIPT_PATTERN }, async (loaded) => {
        const file = loaded.path.split("?")[0];
        const source = await readSource(file).text();
        const isTestFile = TEST_FILE_PATTERN.test(file);
        if (isTestFile) {
          if (skippedFiles.has(file)) return { contents: SKIPPED_TEST_STUB, loader: "ts" };
          recording?.startTest({ file });
        }
        recording?.addImports({ file, imports: resolvedImports({ file, source }).imports });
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
  const { afterAll, beforeEach } = await import("bun:test");
  beforeEach(recording.startRunning);
  afterAll(recording.finish);
}
