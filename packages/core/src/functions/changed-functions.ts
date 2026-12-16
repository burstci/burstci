import { type FunctionMap, instrumentSource } from "./function-map";

export type FunctionChange = { kind: "functions"; indices: Set<number> } | { kind: "outside" };

export const changedFunctions = ({
  functionMap,
  filePath,
  currentText,
}: {
  functionMap: FunctionMap;
  filePath: string;
  currentText: string;
}): { change: FunctionChange } => {
  const current = instrumentSource({ filePath, source: currentText }).functionMap;
  if (
    current.moduleHash !== functionMap.moduleHash ||
    current.functionHashes.length !== functionMap.functionHashes.length
  )
    return { change: { kind: "outside" } };
  return {
    change: {
      kind: "functions",
      indices: new Set(
        functionMap.functionHashes.flatMap((hash, index) =>
          hash === current.functionHashes[index] ? [] : [index],
        ),
      ),
    },
  };
};
