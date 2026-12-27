import { type FunctionMap, functionMapOf } from "./function-map";
import { matchedStatements } from "./matched-statements";
import { type ParsedFunctions, parsedFunctions } from "./parsed-functions";
import { shownIndexOf } from "./probes";
import { type DescribedStatement, pragmasOf, type Statement } from "./statements";
import { jsxNamesOf, usedNames } from "./used-names";

export type FunctionChange =
  | { kind: "functions"; indices: ReadonlySet<number> }
  | { kind: "outside" };

const TYPE_READING_CALL = /\bdefineComponent\b/;

type UsingStatement = {
  pure: boolean;
  names: string[];
  exports: string[];
  used: ReadonlySet<string>;
};

const touches = ({
  used,
  names,
}: {
  used: ReadonlySet<string>;
  names: ReadonlySet<string>;
}): boolean => [...used].some((name) => name === "eval" || names.has(name));

const reachedBy = ({
  names,
  statements,
}: {
  names: ReadonlySet<string>;
  statements: UsingStatement[];
}): { names: ReadonlySet<string>; reached: UsingStatement[] } => {
  const reached = statements.filter(({ used }) => touches({ used, names }));
  const next = new Set([...names, ...reached.flatMap((statement) => statement.names)]);
  return next.size === names.size ? { names, reached } : reachedBy({ names: next, statements });
};

const staysInside = ({ pure, exports }: Pick<UsingStatement, "pure" | "exports">): boolean =>
  pure && exports.length === 0;

const touchedFunctions = ({
  changed,
  described,
  parsed: { functions, comments },
}: {
  changed: Statement[];
  described: DescribedStatement[];
  parsed: ParsedFunctions;
}): { touchedIndices: ReadonlySet<number>; reached: UsingStatement[] } => {
  const changedNames = new Set(changed.flatMap((statement) => statement.names));
  if (changedNames.size === 0) return { touchedIndices: new Set(), reached: [] };
  const { jsxNames } = jsxNamesOf({
    nodes: described.map(({ node }) => node),
    ...pragmasOf({ comments }),
  });
  const { names, reached } = reachedBy({
    names: changedNames,
    statements: described.map(({ node, statement }) => ({
      ...statement,
      used: usedNames({ node, jsxNames }).names,
    })),
  });
  return {
    reached,
    touchedIndices: new Set(
      functions.flatMap(({ node }, index) =>
        touches({ used: usedNames({ node: node.body, jsxNames }).names, names }) ? [index] : [],
      ),
    ),
  };
};

export const changedFunctions = ({
  functionMap,
  filePath,
  currentText,
  readsComments,
  readsTypes,
}: {
  functionMap: FunctionMap;
  filePath: string;
  currentText: string;
  readsComments: boolean;
  readsTypes: boolean;
}): { change: FunctionChange } => {
  const parsed = parsedFunctions({ filePath, source: currentText, findsMeaninglessCode: true });
  const { functionMap: current, described } = functionMapOf({ parsed, source: currentText });
  if (
    !parsed.program ||
    current.pragmaHash !== functionMap.pragmaHash ||
    (readsComments && current.commentsHash !== functionMap.commentsHash) ||
    ((readsComments || readsTypes || TYPE_READING_CALL.test(currentText)) &&
      current.typesHash !== functionMap.typesHash)
  )
    return { change: { kind: "outside" } };
  const { currentIndices, rewordedIndices, changed } = matchedStatements({
    before: functionMap,
    after: current,
  });
  if (!changed.every(staysInside)) return { change: { kind: "outside" } };
  const { touchedIndices, reached } = touchedFunctions({ changed, described, parsed });
  if (!reached.every(staysInside)) return { change: { kind: "outside" } };
  return {
    change: {
      kind: "functions",
      indices: new Set([
        ...currentIndices.flatMap((currentIndex, recordedIndex) =>
          currentIndex === undefined || touchedIndices.has(currentIndex) ? [recordedIndex] : [],
        ),
        ...rewordedIndices.map((index) => shownIndexOf({ index })),
      ]),
    },
  };
};
