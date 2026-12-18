import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import {
  applyEnvironment,
  createPlan,
  finishRecording,
  guardedAsync,
  importRecorderHere,
  modeOptionSchema,
  recordedMessage,
  recordingEnvironment,
  reportPlan,
} from "@burstci/core";

const SET_CURRENT_TESTS_KEY = Symbol.for("burstci.setCurrentTests");
const RUNNER_PATH = fileURLToPath(import.meta.url);

const runOneTest = async ({ testFile }) => {
  Reflect.get(globalThis, SET_CURRENT_TESTS_KEY)?.({ tests: [testFile] });
  await import(testFile);
};

const runTests = async ({ projectRoot }) => {
  const { plan } = createPlan({
    cwd: projectRoot,
    projectRoot,
    coverWholeFiles: process.env.COVER_WHOLE_FILES === "1",
    modeOption: modeOptionSchema.parse(process.env.FIXTURE_MODE),
  });
  reportPlan({ plan });

  const skipped = new Set(plan.skippedTests.map((testFile) => path.join(plan.root, testFile)));
  const testDirectory = path.join(projectRoot, "test");
  const testFiles = fs
    .readdirSync(testDirectory)
    .filter((name) => name.endsWith(".test.mjs"))
    .sort()
    .map((name) => path.join(testDirectory, name))
    .filter((testFile) => plan.runAll || !skipped.has(testFile));

  const setupPath = path.join(projectRoot, "test", "setup.mjs");
  const hasSetup = fs.existsSync(setupPath);
  const recording = plan.shouldRecord ? recordingEnvironment() : undefined;
  const originalEnvironment = {
    BURSTCI_RECORDING_DIRECTORY: process.env.BURSTCI_RECORDING_DIRECTORY,
    NODE_OPTIONS: process.env.NODE_OPTIONS,
  };
  if (recording) {
    applyEnvironment({ environment: recording.environment });
    if (hasSetup) await importRecorderHere();
  }

  if (hasSetup)
    await guardedAsync({
      label: "running the setup",
      run: () => import(setupPath),
      fallback: undefined,
    });

  const runTest = (testFile) => {
    const started = performance.now();
    const { status } = spawnSync(process.execPath, [RUNNER_PATH, "--test", testFile], {
      cwd: projectRoot,
      stdio: "inherit",
    });
    process.stdout.write(`ran: ${path.relative(plan.root, testFile)}\n`);
    return { testFile, passed: status === 0, durationMs: Math.round(performance.now() - started) };
  };

  const results = testFiles.map(runTest);

  if (recording) {
    const relative = (testFile) => path.relative(plan.root, testFile);
    const { filePath, testCount } = finishRecording({
      root: plan.root,
      project: plan.project,
      recordingDirectory: recording.recordingDirectory,
      failedTests: results
        .filter((result) => !result.passed)
        .map(({ testFile }) => relative(testFile)),
      durationsMs: Object.fromEntries(
        results.map(({ testFile, durationMs }) => [relative(testFile), durationMs]),
      ),
      extraGlobalFiles: [
        RUNNER_PATH,
        fileURLToPath(import.meta.resolve("@burstci/core")),
        process.execPath,
      ],
    });
    process.stdout.write(recordedMessage({ root: plan.root, filePath, testCount }).message);
  }
  applyEnvironment({ environment: originalEnvironment });
};

const [mode, target] = process.argv.slice(2);
if (mode === "--test") await runOneTest({ testFile: target });
else await runTests({ projectRoot: path.resolve(mode ?? ".") });
