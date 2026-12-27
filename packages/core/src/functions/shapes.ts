import { textHash } from "../text-hash";
import { childNodes } from "./parsed-functions";
import { isFunctionNode, isSyntaxNode, type SyntaxNode } from "./syntax";

const POSITION_KEYS = new Set(["start", "end", "range", "loc", "parent"]);
const TYPE_KEYS = new Set([
  "typeAnnotation",
  "returnType",
  "typeParameters",
  "typeArguments",
  "superTypeArguments",
  "implements",
  "definite",
]);
const OPTIONAL_CHAIN_PARTS = new Set(["MemberExpression", "CallExpression"]);
const TYPE_WRAPPERS = new Set([
  "ParenthesizedExpression",
  "TSAsExpression",
  "TSSatisfiesExpression",
  "TSNonNullExpression",
]);
const TYPE_STATEMENTS = new Set([
  "TSInterfaceDeclaration",
  "TSTypeAliasDeclaration",
  "TSDeclareFunction",
  "TSIndexSignature",
]);
const OWNED_ELSEWHERE = "\u0000";

const fieldOf = ({ node, key }: { node: object; key: string }) => Reflect.get(node, key);

export const unwrapped = ({ node }: { node: SyntaxNode }): { node: SyntaxNode } => {
  const expression = fieldOf({ node, key: "expression" });
  return TYPE_WRAPPERS.has(node.type) && isSyntaxNode(expression)
    ? unwrapped({ node: expression })
    : { node };
};

export const isTypeOnly = (node: SyntaxNode): boolean => {
  const declaration = fieldOf({ node, key: "declaration" });
  const value = fieldOf({ node, key: "value" });
  return (
    TYPE_STATEMENTS.has(node.type) ||
    fieldOf({ node, key: "declare" }) === true ||
    fieldOf({ node, key: "importKind" }) === "type" ||
    fieldOf({ node, key: "exportKind" }) === "type" ||
    (typeof value === "object" &&
      value !== null &&
      fieldOf({ node: value, key: "type" }) === "TSEmptyBodyFunctionExpression") ||
    (isSyntaxNode(declaration ?? null) && isTypeOnly(declaration))
  );
};

export const valueChildren = ({ node }: { node: object }): { children: SyntaxNode[] } => ({
  children: childNodes({
    node: Object.fromEntries(Object.entries(node).filter(([key]) => !TYPE_KEYS.has(key))),
  }).children.filter((child) => !isTypeOnly(child)),
});

const isOptional = ({ node }: { node: SyntaxNode }): boolean =>
  Reflect.get(node, "optional") === true && !OPTIONAL_CHAIN_PARTS.has(node.type);

export const typeNodes = ({ node }: { node: object }): { types: SyntaxNode[] } => {
  const values = new Set(valueChildren({ node }).children);
  return {
    types: [
      ...childNodes({ node }).children.filter(
        (child) => !values.has(child) || isOptional({ node: child }),
      ),
      ...[...values].flatMap((child) => typeNodes({ node: child }).types),
    ],
  };
};

export const holdsDecorator = ({ node }: { node: SyntaxNode }): boolean =>
  node.type === "Decorator" ||
  childNodes({ node }).children.some((child) => holdsDecorator({ node: child }));

const shapeOf = ({
  value,
  keepsTypes,
}: {
  value: object | string | number | bigint | boolean | null | undefined;
  keepsTypes: boolean;
}): string => {
  if (typeof value !== "object" || value === null) return typeof value + String(value);
  if (Array.isArray(value))
    return `[${value
      .filter((item) => keepsTypes || item === null || !isSyntaxNode(item) || !isTypeOnly(item))
      .map((item) => shapeOf({ value: item, keepsTypes }))
      .join(",")}]`;
  if (!isSyntaxNode(value)) return JSON.stringify(value);
  const { node } = keepsTypes ? { node: value } : unwrapped({ node: value });
  if (node.type === "Literal") return `Literal ${fieldOf({ node, key: "raw" })}`;
  const isFunction = isFunctionNode(node);
  return `{${Object.entries(node)
    .filter(
      ([key]) =>
        !POSITION_KEYS.has(key) &&
        (keepsTypes ||
          (!TYPE_KEYS.has(key) && (key !== "optional" || OPTIONAL_CHAIN_PARTS.has(node.type)))),
    )
    .map(
      ([key, child]) =>
        `${key}:${isFunction && key === "body" ? OWNED_ELSEWHERE : shapeOf({ value: child, keepsTypes })}`,
    )
    .join(";")}}`;
};

export const shapeHash = (input: {
  value: SyntaxNode | SyntaxNode[];
  keepsTypes: boolean;
}): { hash: string } => textHash({ text: shapeOf(input) });
