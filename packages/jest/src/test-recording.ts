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
      calls.set(filePath, (calls.get(filePath) ?? new Set()).add(index));
    },
    recordLoadedSource: ({ filePath, sourceHash }: { filePath: string; sourceHash: string }) => {
      record(recordingEntry({ kind: "load", value: filePath }));
      sourceHashes.set(filePath, sourceHash);
    },
  };
};

export type TestRecording = ReturnType<typeof createTestRecording>;
