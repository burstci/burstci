import { type FunctionMap, functionMapOf } from "./function-map";
import { matchedStatements } from "./matched-statements";
import { parsedFunctions } from "./parsed-functions";
import { describedStatements } from "./statements";
import { usedNames } from "./used-names";

export type FunctionChange =
  | { kind: "functions"; indices: ReadonlySet<number> }
  | { kind: "outside" };

type UsingStatement = {
  pure: boolean;
  names: string[];
  exports: string[];
  used: ReadonlySet<string>;
};

const reachedBy = ({
  names,
  statements,
}: {
  names: ReadonlySet<string>;
  statements: UsingStatement[];
}): { names: ReadonlySet<string>; reached: UsingStatement[] } => {
  const reached = statements.filter(({ used }) => [...used].some((name) => names.has(name)));
  const next = new Set([...names, ...reached.flatMap((statement) => statement.names)]);
  return next.size === names.size ? { names, reached } : reachedBy({ names: next, statements });
};

const staysInside = ({ pure, exports }: Pick<UsingStatement, "pure" | "exports">): boolean =>
  pure && exports.length === 0;

export const changedFunctions = ({
  functionMap,
  filePath,
  currentText,
}: {
  functionMap: FunctionMap;
  filePath: string;
  currentText: string;
}): { change: FunctionChange } => {
  const parsed = parsedFunctions({ filePath, source: currentText, findsMeaninglessCode: true });
  const current = functionMapOf({ parsed });
  if (!parsed.program || current.pragmaHash !== functionMap.pragmaHash)
    return { change: { kind: "outside" } };
  const { statements } = describedStatements({ program: parsed.program });
  const { recordedIndices, removedIndices, changed } = matchedStatements({
    before: functionMap.statements,
    after: statements,
  });
  const { names, reached } = reachedBy({
    names: new Set(changed.flatMap((statement) => statement.names)),
    statements: statements.map(({ node, ...statement }) => ({
      ...statement,
      used: usedNames({ node }).names,
    })),
  });
  if (![...changed, ...reached].every(staysInside)) return { change: { kind: "outside" } };
  const usesChanged = (name: string) => names.has(name) || (name === "eval" && names.size > 0);
  return {
    change: {
      kind: "functions",
      indices: new Set([
        ...removedIndices,
        ...parsed.functions.flatMap(({ node }, index) => {
          const recordedIndex = recordedIndices[index];
          return recordedIndex !== undefined &&
            (functionMap.functionHashes[recordedIndex] !== current.functionHashes[index] ||
              [...usedNames({ node: node.body }).names].some(usesChanged))
            ? [recordedIndex]
            : [];
        }),
      ]),
    },
  };
};
