import path from "node:path";
import { constructible, finishRecording, guarded, recordedMessage } from "@burstci/core";
import { z } from "zod";
import { closeOpenRuntime } from "./open-runtime";
import { jestStateSchema } from "./shared-state";
import { readJestState } from "./state-file";

const testResultSchema = z.object({
  testFilePath: z.string(),
  numFailingTests: z.number(),
  testExecError: z.looseObject({ message: z.string().optional() }).nullish(),
  perfStats: z.object({ start: z.number(), end: z.number() }),
});

const aggregatedResultSchema = z.object({
  testResults: z.array(testResultSchema),
  wasInterrupted: z.boolean().default(false),
});

const globalConfigSchema = z.looseObject({ testNamePattern: z.string().optional() });

const saveRecord = ({ results, globalConfig }: { results: object; globalConfig: object }) => {
  const state = jestStateSchema.parse(readJestState().state);
  const { testResults, wasInterrupted } = aggregatedResultSchema.parse(results);
  const ranSomeTestsOfFiles =
    wasInterrupted || Boolean(globalConfigSchema.parse(globalConfig).testNamePattern);
  const relative = (filePath: string) => path.relative(state.root, filePath);
  const { filePath, testCount, unrecordedCount } = finishRecording({
    root: state.root,
    project: state.project,
    recordingDirectory: state.recordingDirectory,
    failedTests: testResults
      .filter((result) => result.numFailingTests > 0 || result.testExecError)
      .map((result) => relative(result.testFilePath)),
    durationsMs: Object.fromEntries(
      testResults.map((result) => [
        relative(result.testFilePath),
        result.perfStats.end - result.perfStats.start,
      ]),
    ),
    wholeFileTests: ranSomeTestsOfFiles
      ? testResults.map((result) => relative(result.testFilePath))
      : [],
  });
  process.stdout.write(
    testCount === 0 && testResults.length > 0
      ? "burstci: no test file was recorded, so every test keeps running (a custom Jest runner that does not use the Jest runtime cannot be recorded)\n"
      : recordedMessage({ root: state.root, filePath, testCount, unrecordedCount }).message,
  );
};

const createReporter = ({ args: [globalConfig] }: { args: object[] }) => ({
  onRunComplete: (_contexts: Set<object>, results: object) => {
    closeOpenRuntime();
    guarded({
      label: "saving the record",
      run: () => saveRecord({ results, globalConfig }),
      fallback: undefined,
    });
  },
});

export = constructible({ create: createReporter });
