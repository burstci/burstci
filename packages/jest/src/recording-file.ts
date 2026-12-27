import fs from "node:fs";
import path from "node:path";
import { jestRecordingEnvironment } from "./shared-state";
import type { TestRecording } from "./test-recording";

export const writeRecording = ({
  testPath,
  recording,
}: {
  testPath: string;
  recording: TestRecording;
}) => {
  const directory = jestRecordingEnvironment.read().values.BURSTCI_RECORDING_DIRECTORY;
  const { dependencies, calls, sourceHashes } = recording;
  fs.mkdirSync(directory, { recursive: true });
  fs.appendFileSync(
    path.join(directory, `jest-${process.pid}-${Math.random().toString(36).slice(2)}.jsonl`),
    `${JSON.stringify({
      tests: [testPath],
      dependencies: [...dependencies],
      calls: Object.fromEntries([...calls].map(([filePath, indices]) => [filePath, [...indices]])),
      sourceHashes: Object.fromEntries(sourceHashes),
    })}\n`,
  );
};
