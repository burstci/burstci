import { type FunctionMap, functionMapOf } from "./function-map";
import { matchedStatements } from "./matched-statements";
import { parsedFunctions } from "./parsed-functions";
import { shownIndexOf } from "./probes";
import { describedStatements, pragmasOf } from "./statements";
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
}): boolean => names.size > 0 && [...used].some((name) => name === "eval" || names.has(name));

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

export const changedFunctions = ({
  functionMap,
  filePath,
  currentText,
  readsTypes,
}: {
  functionMap: FunctionMap;
  filePath: string;
  currentText: string;
  readsTypes: boolean;
}): { change: FunctionChange } => {
  const parsed = parsedFunctions({ filePath, source: currentText, findsMeaninglessCode: true });
  const current = functionMapOf({ parsed, source: currentText });
  if (
    !parsed.program ||
    current.pragmaHash !== functionMap.pragmaHash ||
    ((readsTypes || TYPE_READING_CALL.test(currentText)) &&
      current.typesHash !== functionMap.typesHash)
  )
    return { change: { kind: "outside" } };
  const { statements } = describedStatements({ program: parsed.program, source: currentText });
  const { jsxNames } = jsxNamesOf({
    nodes: statements.map(({ node }) => node),
    ...pragmasOf({ comments: parsed.comments }),
  });
  const { currentIndices, rewordedIndices, changed } = matchedStatements({
    before: functionMap,
    after: current,
  });
  const { names, reached } = reachedBy({
    names: new Set(changed.flatMap((statement) => statement.names)),
    statements: statements.map(({ node, ...statement }) => ({
      ...statement,
      used: usedNames({ node, jsxNames }).names,
    })),
  });
  if (![...changed, ...reached].every(staysInside)) return { change: { kind: "outside" } };
  const isTouched = parsed.functions.map(({ node }) =>
    touches({ used: usedNames({ node: node.body, jsxNames }).names, names }),
  );
  return {
    change: {
      kind: "functions",
      indices: new Set([
        ...currentIndices.flatMap((currentIndex, recordedIndex) =>
          currentIndex === undefined || isTouched[currentIndex] ? [recordedIndex] : [],
        ),
        ...rewordedIndices.map((index) => shownIndexOf({ index })),
      ]),
    },
  };
};
