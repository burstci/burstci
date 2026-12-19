import fs from "node:fs";
import path from "node:path";
import { jestRecordingEnvironment } from "./shared-state";

export const writeRecording = ({
  testPath,
  dependencies,
}: {
  testPath: string;
  dependencies: Set<string>;
}) => {
  const directory = jestRecordingEnvironment.read().values.BURSTCI_RECORDING_DIRECTORY;
  fs.mkdirSync(directory, { recursive: true });
  fs.appendFileSync(
    path.join(directory, `jest-${process.pid}-${Math.random().toString(36).slice(2)}.jsonl`),
    `${JSON.stringify({ tests: [testPath], dependencies: [...dependencies] })}\n`,
  );
};
