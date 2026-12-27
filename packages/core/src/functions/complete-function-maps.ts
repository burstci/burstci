import fs from "node:fs";
import path from "node:path";
import { guarded } from "../failure";
import type { TestDependencies } from "../record";
import { type FunctionMap, instrumentSource } from "./function-map";

export const completeFunctionMaps = ({
  root,
  tests,
  functionMaps,
}: {
  root: string;
  tests: Record<string, TestDependencies>;
  functionMaps: Record<string, FunctionMap>;
}): { functionMaps: Record<string, FunctionMap> } => {
  const missing = new Set(
    Object.values(tests)
      .flatMap(({ instrumentedFiles }) => instrumentedFiles)
      .filter((filePath) => !Object.hasOwn(functionMaps, filePath)),
  );
  const added = [...missing].flatMap((filePath) =>
    guarded<Array<[string, FunctionMap]>>({
      label: `hashing the functions of ${filePath}`,
      run: () => {
        const source = fs.readFileSync(path.join(root, filePath), "utf8");
        return [[filePath, instrumentSource({ filePath, source }).functionMap]];
      },
      fallback: [],
    }),
  );
  return { functionMaps: { ...functionMaps, ...Object.fromEntries(added) } };
};
