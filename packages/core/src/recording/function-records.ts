import fs from "node:fs";
import path from "node:path";
import { collectCalls } from "../collect/calls";
import { realPathOrSelf } from "../collect/normalize-dependency";
import { guarded } from "../failure";
import { type FunctionMap, instrumentSource, textHash } from "../functions/function-map";
import type { TestDependencies } from "../record";

const hashedFunctions = ({
  root,
  filePath,
  sourceHashes,
}: {
  root: string;
  filePath: string;
  sourceHashes: Set<string>;
}): { functionMap?: FunctionMap } =>
  guarded<{ functionMap?: FunctionMap }>({
    label: `hashing the functions of ${filePath}`,
    run: () => {
      const source = fs.readFileSync(path.join(root, filePath), "utf8");
      const isWhatRan = [...sourceHashes].every((hash) => hash === textHash({ text: source }).hash);
      return isWhatRan
        ? { functionMap: instrumentSource({ filePath, source }).functionMap }
        : { functionMap: undefined };
    },
    fallback: {},
  });

export const functionRecords = ({
  directory,
  root,
  tests,
  wholeFileTests,
}: {
  directory: string;
  root: string;
  tests: Record<string, TestDependencies>;
  wholeFileTests: string[];
}) => {
  const { calls, functionMaps, sourceHashes } = collectCalls({
    directory,
    root: realPathOrSelf({ filePath: root }).realPath,
    tests: Object.keys(tests),
  });
  const transformed = [...sourceHashes].map(([filePath, hashes]) => [
    filePath,
    hashedFunctions({ root, filePath, sourceHashes: hashes }).functionMap,
  ]);
  const wholeFile = new Set(wholeFileTests);
  return {
    calls,
    functionMaps: { ...functionMaps, ...Object.fromEntries(transformed) },
    tests: Object.fromEntries(
      Object.entries(tests).map(([test, dependencies]) => [
        test,
        wholeFile.has(test) ? { ...dependencies, instrumentedFiles: [] } : dependencies,
      ]),
    ),
  };
};
