import type { Statement } from "./statements";

type Placed<Item extends Statement> = { statement: Item; indices: number[] };

const placed = <Item extends Statement>({ statements }: { statements: Item[] }): Placed<Item>[] => {
  const next = { index: 0 };
  return statements.map((statement) => {
    const first = next.index;
    next.index += statement.functionCount;
    return {
      statement,
      indices: Array.from({ length: statement.functionCount }, (_, offset) => first + offset),
    };
  });
};

export const matchedStatements = ({
  before,
  after,
}: {
  before: Statement[];
  after: Statement[];
}): {
  recordedIndices: Array<number | undefined>;
  removedIndices: number[];
  changed: Statement[];
} => {
  const recorded = placed({ statements: before });
  const last = { position: -1 };
  const pairs = placed({ statements: after }).map(({ statement, indices }) => {
    const position = recorded.findIndex(
      (candidate, index) => index > last.position && candidate.statement.hash === statement.hash,
    );
    if (position !== -1) last.position = position;
    return {
      statement,
      indices,
      previous: recorded.at(position === -1 ? recorded.length : position),
    };
  });
  const kept = new Set(pairs.map(({ previous }) => previous));
  const removed = recorded.filter((candidate) => !kept.has(candidate));
  return {
    recordedIndices: pairs.flatMap(({ indices, previous }) =>
      indices.map((_, offset) => previous?.indices[offset]),
    ),
    removedIndices: removed.flatMap(({ indices }) => indices),
    changed: [
      ...removed.map(({ statement }) => statement),
      ...pairs.filter(({ previous }) => previous === undefined).map(({ statement }) => statement),
    ],
  };
};
