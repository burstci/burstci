import { z } from "zod";
import { guarded } from "../failure";
import { textHash } from "../text-hash";
import {
  type FoundFunction,
  type ParsedFunctions,
  parsedFunctions,
  parseSync,
} from "./parsed-functions";
import { callInsertionsOf, type Insertion } from "./probes";
import { shapeHash, typeNodes } from "./shapes";
import {
  type DescribedStatement,
  describedStatements,
  pragmasOf,
  statementSchema,
} from "./statements";
import type { SyntaxNode } from "./syntax";

export const functionMapSchema = z.object({
  pragmaHash: z.string(),
  typesHash: z.string(),
  commentsHash: z.string(),
  functionHashes: z.array(z.string()),
  nestedCounts: z.array(z.number().int().nonnegative()),
  statements: z.array(statementSchema),
});

export type FunctionMap = z.infer<typeof functionMapSchema>;

export { parseSync };

const VUE_TYPE_COMMENT = "@vue-ignore";

const NO_FUNCTIONS: FunctionMap = {
  pragmaHash: "",
  typesHash: "",
  commentsHash: "",
  functionHashes: [],
  nestedCounts: [],
  statements: [],
};

const declaresProperties = ({ node }: FoundFunction): boolean => {
  const parameters: SyntaxNode[] = Reflect.get(node, "params");
  return parameters.some(({ type }) => type === "TSParameterProperty");
};

export const functionMapOf = ({
  parsed: { program, functions, comments },
  source,
}: {
  parsed: ParsedFunctions;
  source: string;
}): { functionMap: FunctionMap; described: DescribedStatement[] } => {
  if (program === undefined) return { functionMap: NO_FUNCTIONS, described: [] };
  const commentTexts = comments.map(({ value }) => value);
  const { described, keepsTypes } = describedStatements({ program, source });
  return {
    described,
    functionMap: {
      pragmaHash: textHash({
        text: [
          ...pragmasOf({ comments }).pragmas,
          ...(functions.some(declaresProperties) ? ["parameter properties"] : []),
        ].join("\n"),
      }).hash,
      typesHash: textHash({
        text: [
          ...typeNodes({ node: program }).types.map(({ start, end }) => source.slice(start, end)),
          ...commentTexts.filter((text) => text.includes(VUE_TYPE_COMMENT)),
        ].join("\n"),
      }).hash,
      commentsHash: textHash({ text: commentTexts.join("\n") }).hash,
      functionHashes: functions.map(({ node }) => shapeHash({ value: node.body, keepsTypes }).hash),
      nestedCounts: functions.map(({ nestedCount }) => nestedCount),
      statements: described.map(({ statement }) => statement),
    },
  };
};

const withInsertions = ({
  source,
  insertions,
}: {
  source: string;
  insertions: Insertion[];
}): { text: string } => {
  const ordered = [...insertions].sort((left, right) => left.offset - right.offset);
  return {
    text: [{ offset: 0, text: "" }, ...ordered]
      .map(({ offset, text }, index) => `${text}${source.slice(offset, ordered.at(index)?.offset)}`)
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
  return {
    code: withInsertions({ source, insertions: callInsertions({ filePath, functions }) }).text,
    functionMap: guarded({
      label: `reading the functions of ${filePath} (it counts as a whole file)`,
      run: () => functionMapOf({ parsed, source }).functionMap,
      fallback: NO_FUNCTIONS,
    }),
  };
};
