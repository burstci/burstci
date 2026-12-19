import {
  coreEnvironment,
  TRANSFORM_TARGET_PREFIX,
  withCleanup,
  withCleanupAsync,
} from "@burstci/core";
import { activate, deactivate } from "./file-hooks";
import { writeRecording } from "./recording-file";

const activeTargets = new Set<string>();

const isText = (value?: string): value is string => value !== undefined;

const writeCurrentTests = () => {
  const tests = [coreEnvironment.read().values.BURSTCI_CURRENT_TESTS]
    .filter(isText)
    .flatMap((text) => text.split("\n"))
    .filter((test) => !test.startsWith(TRANSFORM_TARGET_PREFIX));
  coreEnvironment.write({
    values: { BURSTCI_CURRENT_TESTS: [...tests, ...activeTargets].join("\n") },
  });
};

const startRecording = ({ filename }: { filename: string }) => {
  const target = `${TRANSFORM_TARGET_PREFIX}${filename}`;
  const dependencies = new Set<string>();
  const environment = {
    record: ({ entry }: { entry: string }) => {
      dependencies.add(entry);
    },
  };
  activeTargets.add(target);
  writeCurrentTests();
  activate({ environment });
  return {
    finish: () => {
      deactivate({ environment });
      activeTargets.delete(target);
      writeCurrentTests();
      writeRecording({ testPath: target, dependencies });
    },
  };
};

export const recordingTransform = <Result>({
  filename,
  run,
}: {
  filename: string;
  run: () => Result;
}): Result => withCleanup({ run, cleanup: startRecording({ filename }).finish });

export const recordingTransformAsync = <Result>({
  filename,
  run,
}: {
  filename: string;
  run: () => Promise<Result>;
}): Promise<Result> => withCleanupAsync({ run, cleanup: startRecording({ filename }).finish });
