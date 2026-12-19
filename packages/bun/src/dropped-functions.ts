import fs from "node:fs";
import path from "node:path";
import { CALL_PROBE_NAME, instrumentSource, loadLatestRecord, type Plan } from "@burstci/core";

export type CalledFunctions = Record<string, number[]>;

export type DroppedFile = { file: string; ratio: number; lines: number[] };

const calledFunctions = ({ callsList }: { callsList: CalledFunctions[] }) =>
  new Map(
    [
      ...Map.groupBy(
        callsList.flatMap((calls) => Object.entries(calls)),
        ([file]) => file,
      ),
    ].map(([file, entries]) => [file, new Set(entries.flatMap(([, indices]) => indices))]),
  );

const functionLines = ({ filePath, indices }: { filePath: string; indices: number[] }) => {
  const { code } = instrumentSource({ filePath, source: fs.readFileSync(filePath, "utf8") });
  return {
    lines: indices.map((index) => {
      const probe = `${CALL_PROBE_NAME}?.(${JSON.stringify(filePath)},${index})`;
      return code.slice(0, code.indexOf(probe)).split("\n").length;
    }),
  };
};

export const droppedFunctions = ({
  plan,
  freshCalls,
  standInTests,
  functionsThreshold,
  isIgnored,
}: {
  plan: Plan;
  freshCalls: CalledFunctions;
  standInTests: string[];
  functionsThreshold: number;
  isIgnored: ({ file }: { file: string }) => boolean;
}): { files: DroppedFile[] } => {
  const loaded = loadLatestRecord({ root: plan.root, project: plan.project });
  if (loaded.kind === "missing" || loaded.record.commitSha !== plan.recordCommitSha)
    return { files: [] };
  const { record } = loaded;
  const ignored = new Set([
    ...plan.changedFiles.map(({ filePath }) => filePath),
    ...Object.keys(record.tests),
  ]);
  const before = calledFunctions({ callsList: Object.values(record.calls) });
  const now = calledFunctions({
    callsList: [...standInTests.map((testFile) => record.calls[testFile] ?? {}), freshCalls],
  });
  return {
    files: Object.entries(record.functionMaps).flatMap(([file, functionMap]) => {
      const filePath = path.join(plan.root, file);
      const covered = now.get(file) ?? new Set<number>();
      const dropped = [...(before.get(file) ?? [])].filter((index) => !covered.has(index));
      const ratio = covered.size / functionMap.functionHashes.length;
      if (ignored.has(file) || dropped.length === 0 || ratio >= functionsThreshold) return [];
      if (isIgnored({ file }) || !fs.existsSync(filePath)) return [];
      return [{ file, ratio, lines: functionLines({ filePath, indices: dropped }).lines }];
    }),
  };
};

export const reportDroppedFunctions = ({ files }: { files: DroppedFile[] }) => {
  process.stderr.write(
    `burstci: unchanged files fell below the functions threshold because tests no longer call functions they called in the record:\n${files
      .map(
        ({ file, ratio, lines }) =>
          `  ${file}: functions ${(ratio * 100).toFixed(2)}%, no longer called at line ${lines.join(", ")}\n`,
      )
      .join("")}`,
  );
};
