import {
  coreEnvironment,
  TRANSFORM_TARGET_PREFIX,
  withCleanup,
  withCleanupAsync,
} from "@burstci/core";
import { activate, deactivate, duringTransform } from "./file-hooks";
import { writeRecording } from "./recording-file";
import { createTestRecording } from "./test-recording";

const activeTargets = new Set<string>();

const isText = (value?: string): value is string => value !== undefined;

const writeCurrentTests = () => {
  const tests = [coreEnvironment.read().values.BURSTCI_CURRENT_TESTS]
    .filter(isText)
    .flatMap((text) => text.split("\n"))
    .filter((test) => !test.startsWith(TRANSFORM_TARGET_PREFIX));
  const current = [...tests, ...activeTargets];
  coreEnvironment.write({
    values: { BURSTCI_CURRENT_TESTS: current.length > 0 ? current.join("\n") : undefined },
  });
};

const startRecording = ({ filename }: { filename: string }) => {
  const target = `${TRANSFORM_TARGET_PREFIX}${filename}`;
  const recording = createTestRecording();
  activeTargets.add(target);
  writeCurrentTests();
  activate({ recorder: recording });
  return {
    finish: () => {
      deactivate({ recorder: recording });
      activeTargets.delete(target);
      writeCurrentTests();
      writeRecording({ testPath: target, recording });
    },
  };
};

export const recordingTransform = <Result>({
  filename,
  run,
}: {
  filename: string;
  run: () => Result;
}): Result =>
  withCleanup({
    run: () => duringTransform({ run }),
    cleanup: startRecording({ filename }).finish,
  });

export const recordingTransformAsync = <Result>({
  filename,
  run,
}: {
  filename: string;
  run: () => Promise<Result>;
}): Promise<Result> =>
  withCleanupAsync({
    run: () => duringTransform({ run }),
    cleanup: startRecording({ filename }).finish,
  });
