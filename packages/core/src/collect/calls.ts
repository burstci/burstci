import fs from "node:fs";
import path from "node:path";
import type { FunctionMap } from "../functions/function-map";
import { parseJson } from "../parse-json";
import { type Calls, recordingLineSchema } from "../record";
import { createDependencyNormalizer, realPathOrSelf } from "./normalize-dependency";

const relativeSource = ({
  filePath,
  normalize,
}: {
  filePath: string;
  normalize: ReturnType<typeof createDependencyNormalizer>["normalize"];
}) => {
  const result = normalize({ entry: { kind: "read", filePath } });
  return result.kind === "kept" && result.dependency.kind === "read"
    ? { relativePath: result.dependency.value }
    : {};
};

const mergeCalls = ({ entries }: { entries: Array<[string, number[]]> }): Calls =>
  Object.fromEntries(
    [...Map.groupBy(entries, ([filePath]) => filePath)].map(([filePath, groups]) => [
      filePath,
      [...new Set(groups.flatMap(([, indices]) => indices))].sort((left, right) => left - right),
    ]),
  );

export const collectCalls = ({
  directory,
  root,
  tests,
}: {
  directory: string;
  root: string;
  tests: string[];
}): {
  calls: Record<string, Calls>;
  functionMaps: Record<string, FunctionMap>;
  sourceHashes: Map<string, Set<string>>;
} => {
  const { normalize } = createDependencyNormalizer({ root });
  const processes = fs
    .readdirSync(directory)
    .filter((fileName) => fileName.endsWith(".jsonl"))
    .map((fileName) =>
      fs
        .readFileSync(path.join(directory, fileName), "utf8")
        .split("\n")
        .flatMap((text) => {
          const { value } = parseJson({ text, schema: recordingLineSchema });
          return value ? [value] : [];
        }),
    );
  const lines = processes.flat();
  const relativeEntries = <Value>(entries: Record<string, Value>) =>
    Object.entries(entries).flatMap(([filePath, value]) => {
      const { relativePath } = relativeSource({ filePath, normalize });
      return relativePath === undefined ? [] : [[relativePath, value] as const];
    });
  const callEntriesOf = ({ line }: { line: (typeof lines)[number] }) =>
    relativeEntries(line.calls ?? {}).map(([filePath, indices]): [string, number[]] => [
      filePath,
      indices,
    ]);
  const callEntries = processes.flatMap((processLines) => {
    const lastLineOfTest = new Map(
      processLines.flatMap(({ tests }, lineIndex) =>
        tests
          .filter((test) => test !== "")
          .map(
            (test) =>
              [
                path.relative(root, realPathOrSelf({ filePath: test }).realPath),
                lineIndex,
              ] as const,
          ),
      ),
    );
    return [...lastLineOfTest].map(([test, lastLine]) => ({
      test,
      entries: processLines.slice(0, lastLine + 1).flatMap((line) => callEntriesOf({ line })),
    }));
  });
  const globalEntries = lines
    .filter((line) => line.tests.every((test) => test === ""))
    .flatMap((line) => callEntriesOf({ line }));
  const sourceHashes = Map.groupBy(
    lines.flatMap((line) => relativeEntries(line.sourceHashes ?? {})),
    ([filePath]) => filePath,
  );
  return {
    sourceHashes: new Map(
      [...sourceHashes].map(([filePath, entries]) => [
        filePath,
        new Set(entries.map(([, hash]) => hash)),
      ]),
    ),
    calls: Object.fromEntries(
      tests.map((test) => [
        test,
        mergeCalls({
          entries: [
            ...callEntries.filter((entry) => entry.test === test).flatMap(({ entries }) => entries),
            ...globalEntries,
          ],
        }),
      ]),
    ),
    functionMaps: Object.fromEntries(
      lines.flatMap((line) => relativeEntries(line.functionMaps ?? {})),
    ),
  };
};
