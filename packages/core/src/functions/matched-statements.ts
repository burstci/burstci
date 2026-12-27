import type { FunctionMap } from "./function-map";
import type { Statement } from "./statements";

type Side = Pick<FunctionMap, "functionHashes" | "nestedCounts" | "statements">;

type Placed = { statement: Statement; first: number };

const placed = ({ statements }: { statements: Statement[] }): Placed[] => {
  const next = { first: 0 };
  return statements.map((statement) => {
    const { first } = next;
    next.first += statement.functionCount;
    return { statement, first };
  });
};

const matchedFunctions = ({
  before,
  after,
  recorded,
  current,
}: {
  before: Side;
  after: Side;
  recorded: Placed;
  current: Placed;
}): { currentIndices: Array<number | undefined> } => {
  const state = { changedUntil: recorded.first, shift: current.first - recorded.first };
  return {
    currentIndices: before.functionHashes
      .slice(recorded.first, recorded.first + recorded.statement.functionCount)
      .map((hash, offset) => {
        const recordedIndex = recorded.first + offset;
        if (recordedIndex < state.changedUntil) return undefined;
        const currentIndex = recordedIndex + state.shift;
        if (hash === after.functionHashes[currentIndex]) return currentIndex;
        state.changedUntil = recordedIndex + 1 + before.nestedCounts[recordedIndex];
        state.shift += after.nestedCounts[currentIndex] - before.nestedCounts[recordedIndex];
        return undefined;
      }),
  };
};

export const matchedStatements = ({
  before,
  after,
}: {
  before: Side;
  after: Side;
}): {
  currentIndices: Array<number | undefined>;
  rewordedIndices: number[];
  changed: Statement[];
} => {
  const added = new Set(placed(after));
  const last = { position: -1 };
  const currents = [...added];
  const pairs = placed(before).map((recorded) => {
    const position = currents.findIndex(
      ({ statement }, index) => index > last.position && statement.hash === recorded.statement.hash,
    );
    if (position === -1) return { recorded };
    last.position = position;
    added.delete(currents[position]);
    return { recorded, current: currents[position] };
  });
  return {
    currentIndices: pairs.flatMap(({ recorded, current }) =>
      current
        ? matchedFunctions({ before, after, recorded, current }).currentIndices
        : Array.from({ length: recorded.statement.functionCount }, () => undefined),
    ),
    rewordedIndices: pairs.flatMap(({ recorded: { statement, first }, current }) =>
      current?.statement.textHash === statement.textHash
        ? []
        : Array.from({ length: statement.functionCount }, (_, offset) => first + offset),
    ),
    changed: [
      ...pairs.filter(({ current }) => !current).map(({ recorded }) => recorded.statement),
      ...[...added].map(({ statement }) => statement),
    ],
  };
};
