import path from "node:path";
import { constructible, guarded } from "@burstci/core";
import type {
  FullConfig,
  FullResult,
  Suite,
  TestCase,
  TestError,
  TestResult,
} from "@playwright/test/reporter";
import { type FinishedTest, finishPlaywrightRecording } from "./finish-playwright-recording";
import { ranPartOfFiles } from "./partial-run";
import { requiredSavedState } from "./state-file";

const finishedTestOf = ({ test }: { test: TestCase }): { finished: FinishedTest } => ({
  finished: {
    file: test.location.file,
    project: test.titlePath()[1],
    failed: test.outcome() === "unexpected",
  },
});

const createReporter = () => {
  const { state } = requiredSavedState();
  const collected: {
    config?: FullConfig;
    tests: TestCase[];
    dependents: Map<string, string[]>;
    errors: string[];
  } = {
    tests: [],
    dependents: new Map(),
    errors: [],
  };
  const durationsMs = new Map<string, number>();
  return {
    onBegin: (config: FullConfig, suite: Suite) => {
      collected.config = config;
      collected.tests = suite.allTests();
      const { projects } = config;
      const dependencies = new Set(projects.flatMap((project) => project.dependencies));
      collected.dependents = new Map(
        [...dependencies].map((dependency) => [
          dependency,
          projects
            .filter((project) => project.dependencies.includes(dependency))
            .map((project) => project.name),
        ]),
      );
    },
    onTestEnd: (test: TestCase, result: TestResult) => {
      const relative = path.relative(state.root, test.location.file);
      durationsMs.set(relative, (durationsMs.get(relative) ?? 0) + result.duration);
    },
    onError: (error: TestError) => {
      collected.errors = [...collected.errors, `${error.message}`];
    },
    onEnd: async (result: FullResult) => {
      if (state.shouldRecord && state.recordingDirectory) {
        const { recordingDirectory } = state;
        guarded({
          label: "saving the record",
          run: () =>
            finishPlaywrightRecording({
              state,
              recordingDirectory,
              tests: collected.tests.map((test) => finishedTestOf({ test }).finished),
              dependents: collected.dependents,
              durationsMs: Object.fromEntries(durationsMs),
              ranPartOfFiles: ranPartOfFiles({
                config: collected.config,
                result,
                tests: collected.tests,
              }),
            }),
          fallback: undefined,
        });
      }
      const onlyNoTests = collected.errors.every((message) => /No tests found/.test(message));
      if (
        !state.runAll &&
        result.status === "failed" &&
        collected.tests.length === 0 &&
        onlyNoTests
      ) {
        process.stdout.write(
          "burstci: no test is related to the changes, passing without running\n",
        );
        return { status: "passed" };
      }
      return undefined;
    },
    printsToStdio: () => false,
  };
};

export = constructible({ create: createReporter });
