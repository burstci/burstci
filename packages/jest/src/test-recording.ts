import { recordingEntry } from "@burstci/core";

export const createTestRecording = () => {
  const dependencies = new Set<string>();
  const calls = new Map<string, Set<number>>();
  const sourceHashes = new Map<string, string>();
  const record = ({ entry }: { entry?: string }) => {
    if (entry !== undefined) dependencies.add(entry);
  };
  return {
    dependencies,
    calls,
    sourceHashes,
    record,
    recordCall: ({ filePath, index }: { filePath: string; index: number }) => {
      const indices = calls.get(filePath);
      if (indices) indices.add(index);
      else calls.set(filePath, new Set([index]));
    },
    recordLoadedSource: ({ filePath, sourceHash }: { filePath: string; sourceHash: string }) => {
      record(recordingEntry({ kind: "load", value: filePath }));
      sourceHashes.set(filePath, sourceHash);
    },
  };
};

export type TestRecording = ReturnType<typeof createTestRecording>;
