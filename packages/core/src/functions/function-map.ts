import { z } from "zod";
import { textHash } from "../text-hash";
import { type FoundFunction, parsedFunctions, parseSync } from "./parsed-functions";
import { callInsertionsOf, type Insertion } from "./probes";
import { shapeHash } from "./shapes";
import { describedStatements, pragmasOf, statementSchema } from "./statements";

export const functionMapSchema = z.object({
  pragmaHash: z.string(),
  functionHashes: z.array(z.string()),
  nestedCounts: z.array(z.number().int().nonnegative()),
  statements: z.array(statementSchema),
});

export type FunctionMap = z.infer<typeof functionMapSchema>;

export { parseSync };

export const functionMapOf = ({
  parsed: { program, functions, comments },
}: {
  parsed: ReturnType<typeof parsedFunctions>;
}): FunctionMap => {
  if (program === undefined)
    return { pragmaHash: "", functionHashes: [], nestedCounts: [], statements: [] };
  const { statements, keepsTypes } = describedStatements({ program });
  return {
    pragmaHash: textHash({ text: pragmasOf({ comments }).pragmas.join("\n") }).hash,
    functionHashes: functions.map(({ node }) => shapeHash({ value: node.body, keepsTypes }).hash),
    nestedCounts: functions.map(({ nestedCount }) => nestedCount),
    statements: statements.map(({ hash, pure, names, exports, functionCount }) => ({
      hash,
      pure,
      names,
      exports,
      functionCount,
    })),
  };
};

type Replacement = { start: number; end: number; text: string };

const replaced = ({
  source,
  range,
  replacements,
}: {
  source: string;
  range: { start: number; end: number };
  replacements: Replacement[];
}): { text: string } => {
  const ordered = [...replacements].sort((left, right) => left.start - right.start);
  const ends = [...ordered.map(({ start }) => start), range.end];
  return {
    text: [range.start, ...ordered.map(({ end }) => end)]
      .map(
        (start, index) => `${source.slice(start, ends.at(index))}${ordered.at(index)?.text ?? ""}`,
      )
      .join(""),
  };
};

export const callInsertions = ({
  filePath,
  functions,
}: {
  filePath: string;
  functions: FoundFunction[];
}): Insertion[] =>
  functions.flatMap(({ node }, index) => callInsertionsOf({ filePath, node, index }));

export const instrumentSource = ({
  filePath,
  source,
}: {
  filePath: string;
  source: string;
}): { code: string; functionMap: FunctionMap } => {
  const parsed = parsedFunctions({ filePath, source });
  const { functions } = parsed;
  const insertions = callInsertions({ filePath, functions });
  return {
    code: replaced({
      source,
      range: { start: 0, end: source.length },
      replacements: insertions.map(({ offset, text }) => ({ start: offset, end: offset, text })),
    }).text,
    functionMap: functionMapOf({ parsed }),
  };
};
