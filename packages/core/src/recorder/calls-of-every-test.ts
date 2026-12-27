import { createCallLog } from "./call-log";
import { createOutput } from "./output";

export const createCallRecorderOfEveryTest = ({ directory }: { directory: string }) => {
  const output = createOutput({ directory });
  const callLog = createCallLog();
  return {
    recordCall: ({ filePath, index }: { filePath: string; index: number }) => {
      if (!callLog.add({ filePath, index }).added) return;
      const { calls } = callLog.take();
      output.write({ text: `${JSON.stringify({ tests: [], dependencies: [], calls })}\n` });
    },
  };
};
