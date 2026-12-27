const FUNCTION_TYPES = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

export type SyntaxNode = {
  type: string;
  start: number;
  end: number;
  body?: SyntaxNode | SyntaxNode[];
};

export const isSyntaxNode = (value: object | null): value is SyntaxNode =>
  value !== null &&
  typeof Reflect.get(value, "type") === "string" &&
  typeof Reflect.get(value, "start") === "number" &&
  typeof Reflect.get(value, "end") === "number";

export type FunctionNode = SyntaxNode & { body: SyntaxNode };

export const isFunctionNode = (node: SyntaxNode): node is FunctionNode =>
  FUNCTION_TYPES.has(node.type) &&
  typeof node.body === "object" &&
  node.body !== null &&
  !Array.isArray(node.body);
