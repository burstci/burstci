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

const functionNodes = ({ node }: { node: object }): { functions: FunctionNode[] } => ({
  functions: childNodes({ node }).children.flatMap((child) => [
    ...(isFunctionNode(child) ? [child] : []),
    ...functionNodes({ node: child }).functions,
  ]),
});

const textHash = ({ text }: { text: string }) => ({
  hash: createHash("sha1").update(text).digest("hex").slice(0, 16),
});

type BodyRange = { start: number; end: number };

const OWNED_ELSEWHERE = "\u0000";

const ownHash = ({
  source,
  range,
  bodies,
}: {
  source: string;
  range: BodyRange;
  bodies: BodyRange[];
}): { hash: string } => {
  const inside = bodies.filter(
    (body) =>
      range.start <= body.start &&
      body.end <= range.end &&
      !(body.start === range.start && body.end === range.end),
  );
  const outermost = inside.filter(
    (body) =>
      !inside.some((other) => other !== body && other.start <= body.start && body.end <= other.end),
  );
  const pieces = [...outermost]
    .sort((left, right) => left.start - right.start)
    .reduce(
      ({ text, cursor }, body) => ({
        text: text + source.slice(cursor, body.start) + OWNED_ELSEWHERE,
        cursor: body.end,
      }),
      { text: "", cursor: range.start },
    );
  return textHash({ text: pieces.text + source.slice(pieces.cursor, range.end) });
};

const probeOf = ({ filePath, index }: { filePath: string; index: number }) =>
  `globalThis.${CALL_PROBE_NAME}?.(${JSON.stringify(filePath)},${index})`;

const directiveSchema = z.object({ directive: z.string(), end: z.number() });

const insertionsOf = ({
  node,
  probe,
}: {
  node: FunctionNode;
  probe: string;
}): Array<{ offset: number; text: string }> => {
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
  const bodies = functions.map(({ body }) => ({ start: body.start, end: body.end }));
  const insertions = functions
    .flatMap((node, index) => insertionsOf({ node, probe: probeOf({ filePath, index }) }))
    .sort((left, right) => right.offset - left.offset);
  const code = insertions.reduce(
    (text, { offset, text: inserted }) => text.slice(0, offset) + inserted + text.slice(offset),
    source,
  );
  return {
    code,
    functionMap: {
      moduleHash: ownHash({ source, range: { start: 0, end: source.length }, bodies }).hash,
      functionHashes: bodies.map((range) => ownHash({ source, range, bodies }).hash),
    },
  };
};
