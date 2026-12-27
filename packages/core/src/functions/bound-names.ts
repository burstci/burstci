import { childNodes } from "./parsed-functions";
import type { SyntaxNode } from "./syntax";

const TARGET_KEYS: Record<string, string> = {
  AssignmentPattern: "left",
  Property: "value",
  RestElement: "argument",
  TSParameterProperty: "parameter",
  ObjectPattern: "properties",
  ArrayPattern: "elements",
};
const BINDING_KEYS: Record<string, string> = {
  VariableDeclarator: "id",
  FunctionDeclaration: "id",
  FunctionExpression: "id",
  ClassDeclaration: "id",
  ClassExpression: "id",
  CatchClause: "param",
};

export const targetNames = ({ target }: { target: SyntaxNode | null }): { names: string[] } => {
  if (target === null) return { names: [] };
  if (target.type === "Identifier") return { names: [Reflect.get(target, "name")] };
  const inner: Array<SyntaxNode | null> = [
    Reflect.get(target, TARGET_KEYS[target.type] ?? "") ?? null,
  ].flat();
  return { names: inner.flatMap((child) => targetNames({ target: child }).names) };
};

const targetsOf = ({ node }: { node: SyntaxNode }): Array<SyntaxNode | null> => [
  Reflect.get(node, BINDING_KEYS[node.type] ?? "") ?? null,
  ...(Reflect.get(node, "params") ?? []),
];

export const boundNames = ({ node }: { node: SyntaxNode }): { names: string[] } => ({
  names: [
    ...targetsOf({ node }).flatMap((target) => targetNames({ target }).names),
    ...childNodes({ node }).children.flatMap((child) => boundNames({ node: child }).names),
  ],
});
