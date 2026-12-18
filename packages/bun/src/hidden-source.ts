import { attempt } from "@burstci/core";
import { parseSync } from "oxc-parser/src-js/index.js";

type Edit = { start: number; end: number; text: string };
type Specifier = { start: number; end: number; value: string; required: boolean };
type SyntaxNode = { type: string; start: number; end: number };

const isSyntaxNode = (value: object | null): value is SyntaxNode =>
  value !== null &&
  typeof Reflect.get(value, "type") === "string" &&
  typeof Reflect.get(value, "start") === "number";

const field = ({ node, name }: { node: SyntaxNode; name: string }): SyntaxNode | undefined => {
  const value = Reflect.get(node, name);
  return typeof value === "object" && isSyntaxNode(value) ? value : undefined;
};

const childEntries = ({ node }: { node: SyntaxNode }) =>
  Object.entries(node).flatMap(([name, value]) =>
    (Array.isArray(value) ? value : [value])
      .filter((child) => typeof child === "object" && isSyntaxNode(child))
      .map((child: SyntaxNode) => ({ name, child })),
  );

type Visit = { node: SyntaxNode; parent: SyntaxNode | undefined; name: string };

const allNodes = ({ root }: { root: SyntaxNode }): Visit[] => {
  const visit = ({ node, parent, name }: Visit): Visit[] => [
    { node, parent, name },
    ...childEntries({ node }).flatMap((entry) =>
      visit({ node: entry.child, parent: node, name: entry.name }),
    ),
  ];
  return visit({ node: root, parent: undefined, name: "" });
};

const identifierName = ({ node }: { node: SyntaxNode | undefined }) =>
  node?.type === "Identifier" ? String(Reflect.get(node, "name")) : undefined;

const stringLiteral = ({ node }: { node: SyntaxNode | undefined }) => {
  const value = node?.type === "Literal" ? Reflect.get(node, "value") : undefined;
  return node && typeof value === "string"
    ? { start: node.start, end: node.end, value }
    : undefined;
};

const requiredSpecifier = ({ node }: { node: SyntaxNode }): Specifier[] => {
  if (node.type !== "CallExpression") return [];
  const callee = field({ node, name: "callee" });
  const isRequire =
    identifierName({ node: callee }) === "require" ||
    (callee?.type === "MemberExpression" &&
      identifierName({ node: field({ node: callee, name: "object" }) }) === "require" &&
      identifierName({ node: field({ node: callee, name: "property" }) }) === "resolve");
  const [argument] = [Reflect.get(node, "arguments")].flat();
  const literal = stringLiteral({ node: typeof argument === "object" ? argument : undefined });
  return isRequire && literal ? [{ ...literal, required: true }] : [];
};

const MODULE_SOURCE_TYPES = new Set([
  "ImportDeclaration",
  "ExportNamedDeclaration",
  "ExportAllDeclaration",
  "ImportExpression",
]);

const isImportMeta = ({ node }: { node: SyntaxNode }) =>
  node.type === "MetaProperty" &&
  identifierName({ node: field({ node, name: "meta" }) }) === "import" &&
  identifierName({ node: field({ node, name: "property" }) }) === "meta";

const MODULE_VALUES = { __dirname: "dir", __filename: "path" } as const;

const isReference = ({ node, parent, name }: Visit) =>
  !(
    (parent?.type === "MemberExpression" &&
      name === "property" &&
      !Reflect.get(parent, "computed")) ||
    (parent?.type === "Property" && name === "key" && !Reflect.get(parent, "computed"))
  ) && node.type === "Identifier";

const BINDING_PARENTS = new Set([
  "VariableDeclarator",
  "FunctionDeclaration",
  "ImportSpecifier",
  "ImportDefaultSpecifier",
]);

export const rewriteHiddenSource = ({
  file,
  source,
  metaName,
  resolve,
}: {
  file: string;
  source: string;
  metaName: string;
  resolve: (specifier: Specifier) => string;
}): { contents?: string } => {
  const parsed = attempt({ run: () => parseSync(file, source) });
  if (parsed.kind === "failed" || parsed.value.errors.length > 0) return {};
  const visits = allNodes({ root: parsed.value.program });
  const specifiers: Specifier[] = visits.flatMap(({ node }) => {
    const literal = MODULE_SOURCE_TYPES.has(node.type)
      ? stringLiteral({ node: field({ node, name: "source" }) })
      : undefined;
    return literal ? [{ ...literal, required: false }] : requiredSpecifier({ node });
  });
  const resolved = attempt({
    run: () =>
      specifiers.map((specifier) => ({
        start: specifier.start,
        end: specifier.end,
        text: JSON.stringify(resolve(specifier)),
      })),
  });
  if (resolved.kind === "failed") return {};
  const declared = new Set(
    visits.flatMap((visit) =>
      visit.parent && BINDING_PARENTS.has(visit.parent.type) && visit.name !== "init"
        ? [identifierName({ node: visit.node }) ?? ""]
        : [],
    ),
  );
  const moduleValueEdits = visits.flatMap((visit): Edit[] => {
    const name = identifierName({ node: visit.node });
    if (name !== "__dirname" && name !== "__filename") return [];
    if (declared.has(name) || !isReference(visit)) return [];
    const replacement = `${metaName}.${MODULE_VALUES[name]}`;
    const shorthand = visit.parent?.type === "Property" && Reflect.get(visit.parent, "shorthand");
    return [
      {
        start: visit.node.start,
        end: visit.node.end,
        text: shorthand ? `${name}: ${replacement}` : replacement,
      },
    ];
  });
  const edits = [
    ...resolved.value,
    ...visits
      .filter(({ node }) => isImportMeta({ node }))
      .map(({ node }) => ({ start: node.start, end: node.end, text: metaName })),
    ...moduleValueEdits,
  ].sort((left, right) => right.start - left.start);
  return {
    contents: edits.reduce(
      (text, { start, end, text: replacement }) =>
        text.slice(0, start) + replacement + text.slice(end),
      source,
    ),
  };
};
