import { z } from "zod";
import { guarded } from "../failure";
import { textHash } from "../text-hash";
import { type FoundFunction, parsedFunctions, parseSync } from "./parsed-functions";
import { callInsertionsOf, type Insertion } from "./probes";
import { shapeHash, typeNodes } from "./shapes";
import { describedStatements, pragmasOf, statementSchema } from "./statements";

export const functionMapSchema = z.object({
  pragmaHash: z.string(),
  typesHash: z.string(),
  functionHashes: z.array(z.string()),
  nestedCounts: z.array(z.number().int().nonnegative()),
  statements: z.array(statementSchema),
});

export type FunctionMap = z.infer<typeof functionMapSchema>;

export { parseSync };

const NO_FUNCTIONS: FunctionMap = {
  pragmaHash: "",
  typesHash: "",
  functionHashes: [],
  nestedCounts: [],
  statements: [],
};

export const functionMapOf = ({
  parsed: { program, functions, comments },
  source,
}: {
  parsed: ReturnType<typeof parsedFunctions>;
  source: string;
}): FunctionMap => {
  if (program === undefined) return NO_FUNCTIONS;
  const { statements, keepsTypes } = describedStatements({ program, source });
  return {
    pragmaHash: textHash({ text: pragmasOf({ comments }).pragmas.join("\n") }).hash,
    typesHash: textHash({
      text: typeNodes({ node: program })
        .types.map(({ start, end }) => source.slice(start, end))
        .join("\n"),
    }).hash,
    functionHashes: functions.map(({ node }) => shapeHash({ value: node.body, keepsTypes }).hash),
    nestedCounts: functions.map(({ nestedCount }) => nestedCount),
    statements: statements.map(({ hash, textHash: text, pure, names, exports, functionCount }) => ({
      hash,
      textHash: text,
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
    functionMap: guarded({
      label: `reading the functions of ${filePath} (it counts as a whole file)`,
      run: () => functionMapOf({ parsed, source }),
      fallback: NO_FUNCTIONS,
    }),
  };
};
