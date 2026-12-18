import { createHash } from "node:crypto";
import { parseSync } from "oxc-parser";
import { z } from "zod";
import { attempt } from "../failure";

export const functionMapSchema = z.object({
  moduleHash: z.string(),
  functionHashes: z.array(z.string()),
});

export type FunctionMap = z.infer<typeof functionMapSchema>;

export const CALL_PROBE_NAME = "__burstciCall";

const FUNCTION_TYPES = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

type SyntaxNode = {
  type: string;
  start: number;
  end: number;
  body?: SyntaxNode | SyntaxNode[];
};

const isSyntaxNode = (value: object | null): value is SyntaxNode =>
  value !== null &&
  typeof Reflect.get(value, "type") === "string" &&
  typeof Reflect.get(value, "start") === "number" &&
  typeof Reflect.get(value, "end") === "number";

type FunctionNode = SyntaxNode & { body: SyntaxNode };

const isFunctionNode = (node: SyntaxNode): node is FunctionNode =>
  FUNCTION_TYPES.has(node.type) &&
  typeof node.body === "object" &&
  node.body !== null &&
  !Array.isArray(node.body);

const childNodes = ({ node }: { node: object }): { children: SyntaxNode[] } => ({
  children: Object.values(node)
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .filter((value) => typeof value === "object" && isSyntaxNode(value)),
});

type FoundFunction = { node: FunctionNode; owner?: FunctionNode };

const contains = ({ outer, inner }: { outer: SyntaxNode; inner: SyntaxNode }) =>
  outer.start <= inner.start && inner.end <= outer.end;

const functionNodes = ({
  node,
  owner,
}: {
  node: object;
  owner?: FunctionNode;
}): { functions: FoundFunction[] } => ({
  functions: childNodes({ node }).children.flatMap((child) => {
    const childOwner =
      isSyntaxNode(node) && isFunctionNode(node) && contains({ outer: node.body, inner: child })
        ? node
        : owner;
    return [
      ...(isFunctionNode(child) ? [{ node: child, owner: childOwner }] : []),
      ...functionNodes({ node: child, owner: childOwner }).functions,
    ];
  }),
});

const textHash = ({ text }: { text: string }) => ({
  hash: createHash("sha1").update(text).digest("hex").slice(0, 16),
});

type BodyRange = { start: number; end: number };

const OWNED_ELSEWHERE = "\u0000";

const ownHash = ({
  source,
  range,
  nested,
}: {
  source: string;
  range: BodyRange;
  nested: BodyRange[];
}): { hash: string } => {
  const ordered = [...nested].sort((left, right) => left.start - right.start);
  const ends = [...ordered.map(({ start }) => start), range.end];
  return textHash({
    text: [range.start, ...ordered.map(({ end }) => end)]
      .map((start, index) => source.slice(start, ends.at(index)))
      .join(OWNED_ELSEWHERE),
  });
};

const probeOf = ({ filePath, index }: { filePath: string; index: number }) =>
  `globalThis.${CALL_PROBE_NAME}?.(${JSON.stringify(filePath)},${index})`;

type Insertion = { offset: number; text: string };

const directiveSchema = z.object({ directive: z.string(), end: z.number() });

const insertionsOf = ({ node, probe }: { node: FunctionNode; probe: string }): Insertion[] => {
  if (node.body.type !== "BlockStatement")
    return [
      { offset: node.body.start, text: `(${probe},` },
      { offset: node.body.end, text: ")" },
    ];
  const lastDirective = z
    .array(z.looseObject({}))
    .parse(Reflect.get(node.body, "body"))
    .flatMap((statement) => {
      const directive = directiveSchema.safeParse(statement);
      return directive.success ? [directive.data] : [];
    })
    .at(-1);
  return [{ offset: lastDirective?.end ?? node.body.start + 1, text: `;${probe};` }];
};

const withInsertions = ({
  source,
  insertions,
}: {
  source: string;
  insertions: Insertion[];
}): { code: string } => {
  const ordered = [...insertions].sort((left, right) => left.offset - right.offset);
  const offsets = ordered.map(({ offset }) => offset);
  return {
    code: [0, ...offsets]
      .flatMap((start, index) => [
        source.slice(start, offsets.at(index)),
        ordered.at(index)?.text ?? "",
      ])
      .join(""),
  };
};

export const instrumentSource = ({
  filePath,
  source,
}: {
  filePath: string;
  source: string;
}): { code: string; functionMap: FunctionMap } => {
  const parsed = attempt({ run: () => parseSync(filePath, source) });
  const functions =
    parsed.kind === "succeeded" && parsed.value.errors.length === 0
      ? functionNodes({ node: parsed.value.program }).functions
      : [];
  const bodyOf = ({ node }: { node: FunctionNode }): BodyRange => ({
    start: node.body.start,
    end: node.body.end,
  });
  const nestedBodies = Map.groupBy(functions, ({ owner }) => owner);
  const nestedIn = ({ owner }: { owner?: FunctionNode }) =>
    (nestedBodies.get(owner) ?? []).map(bodyOf);
  const insertions = functions.flatMap(({ node }, index) =>
    insertionsOf({ node, probe: probeOf({ filePath, index }) }),
  );
  return {
    code: withInsertions({ source, insertions }).code,
    functionMap: {
      moduleHash: ownHash({
        source,
        range: { start: 0, end: source.length },
        nested: nestedIn({}),
      }).hash,
      functionHashes: functions.map(
        ({ node }) =>
          ownHash({ source, range: bodyOf({ node }), nested: nestedIn({ owner: node }) }).hash,
      ),
    },
  };
};
