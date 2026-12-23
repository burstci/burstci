import { createHash } from "node:crypto";
import { parseSync } from "oxc-parser/src-js/index.js";
import { z } from "zod";
import { attempt } from "../failure";

export const functionMapSchema = z.object({
  moduleHash: z.string(),
  functionHashes: z.array(z.string()),
});

export type FunctionMap = z.infer<typeof functionMapSchema>;

export { parseSync };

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

const functionNodes = ({
  node,
  owner,
}: {
  node: object;
  owner?: FunctionNode;
}): { functions: FoundFunction[] } => ({
  functions: childNodes({ node }).children.flatMap((child) => {
    const childOwner =
      isSyntaxNode(node) && isFunctionNode(node) && child === node.body ? node : owner;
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

type Replacement = { start: number; end: number; text: string };

const replaced = ({
  source,
  range,
  replacements,
}: {
  source: string;
  range: BodyRange;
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

const ownHash = ({
  source,
  range,
  nested,
}: {
  source: string;
  range: BodyRange;
  nested: BodyRange[];
}): { hash: string } =>
  textHash({
    text: replaced({
      source,
      range,
      replacements: nested.map(({ start, end }) => ({ start, end, text: OWNED_ELSEWHERE })),
    }).text,
  });

const bodyOf = ({ node }: { node: FunctionNode }): BodyRange => ({
  start: node.body.start,
  end: node.body.end,
});

export const callProbeOf = ({ filePath, index }: { filePath: string; index: number }) =>
  `globalThis.Reflect.get(globalThis,"${CALL_PROBE_NAME}")?.(${JSON.stringify(filePath)},${index})`;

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
  const nestedBodies = Map.groupBy(functions, ({ owner }) => owner);
  const nestedIn = ({ owner }: { owner?: FunctionNode }) =>
    (nestedBodies.get(owner) ?? []).map(bodyOf);
  const insertions = functions.flatMap(({ node }, index) =>
    insertionsOf({ node, probe: callProbeOf({ filePath, index }) }),
  );
  return {
    code: replaced({
      source,
      range: { start: 0, end: source.length },
      replacements: insertions.map(({ offset, text }) => ({ start: offset, end: offset, text })),
    }).text,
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
