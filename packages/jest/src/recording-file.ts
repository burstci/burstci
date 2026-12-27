import fs from "node:fs";
import path from "node:path";
import { jestRecordingEnvironment } from "./shared-state";
import type { TestRecording } from "./test-recording";

export const appendRecording = ({ name, line }: { name: string; line: object }) => {
  const directory = jestRecordingEnvironment.read().values.BURSTCI_RECORDING_DIRECTORY;
  fs.mkdirSync(directory, { recursive: true });
  fs.appendFileSync(
    path.join(directory, `jest-${process.pid}-${name}.jsonl`),
    `${JSON.stringify(line)}\n`,
  );
};

export const writeRecording = ({
  testPath,
  recording: { dependencies, calls, sourceHashes },
}: {
  testPath: string;
  recording: TestRecording;
}) =>
  appendRecording({
    name: Math.random().toString(36).slice(2),
    line: {
      tests: [testPath],
      dependencies: [...dependencies],
      calls: Object.fromEntries([...calls].map(([filePath, indices]) => [filePath, [...indices]])),
      sourceHashes: Object.fromEntries(sourceHashes),
    },
  });
