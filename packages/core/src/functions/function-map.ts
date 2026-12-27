import { createHash } from "node:crypto";
import { parseSync } from "oxc-parser/src-js/index.js";
import { z } from "zod";
import { attempt } from "../failure";
import { callInsertionsOf, type Insertion, loadInsertionsOf } from "./probes";
import { type FunctionNode, isFunctionNode, isSyntaxNode, type SyntaxNode } from "./syntax";

export const functionMapSchema = z.object({
  moduleHash: z.string(),
  functionHashes: z.array(z.string()),
});

export type FunctionMap = z.infer<typeof functionMapSchema>;

export { parseSync };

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

export const textHash = ({ text }: { text: string }) => ({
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

export const instrumentSource = ({
  filePath,
  source,
  withLoadProbe = false,
}: {
  filePath: string;
  source: string;
  withLoadProbe?: boolean;
}): { code: string; functionMap: FunctionMap; insertions: Insertion[] } => {
  const parsed = attempt({ run: () => parseSync(filePath, source) });
  const program =
    parsed.kind === "succeeded" && parsed.value.errors.length === 0
      ? parsed.value.program
      : undefined;
  const functions = program ? functionNodes({ node: program }).functions : [];
  const nestedBodies = Map.groupBy(functions, ({ owner }) => owner);
  const nestedIn = ({ owner }: { owner?: FunctionNode }) =>
    (nestedBodies.get(owner) ?? []).map(bodyOf);
  const insertions = [
    ...functions.flatMap(({ node }, index) => callInsertionsOf({ filePath, node, index })),
    ...(program && withLoadProbe
      ? loadInsertionsOf({ filePath, sourceHash: textHash({ text: source }).hash, program })
      : []),
  ];
  return {
    insertions,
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
