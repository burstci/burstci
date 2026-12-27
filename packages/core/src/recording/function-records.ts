import fs from "node:fs";
import path from "node:path";
import { collectCalls } from "../collect/calls";
import { realPathOrSelf } from "../collect/normalize-dependency";
import { guarded } from "../failure";
import { type FunctionMap, instrumentSource } from "../functions/function-map";
import type { TestDependencies } from "../record";
import { textHash } from "../text-hash";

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
      const { hash: currentHash } = textHash({ text: source });
      return [...sourceHashes].every((hash) => hash === currentHash)
        ? { functionMap: instrumentSource({ filePath, source }).functionMap }
        : {};
    },
    fallback: {},
  });

export const functionRecords = ({
  directory,
  root,
  tests,
  ranPartOfFiles,
}: {
  directory: string;
  root: string;
  tests: Record<string, TestDependencies>;
  ranPartOfFiles: boolean;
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
  return {
    calls,
    functionMaps: { ...functionMaps, ...Object.fromEntries(transformed) },
    tests: Object.fromEntries(
      Object.entries(tests).map(([test, dependencies]) => [
        test,
        ranPartOfFiles ? { ...dependencies, instrumentedFiles: [] } : dependencies,
      ]),
    ),
  };
};
