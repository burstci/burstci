import { childNodes } from "./parsed-functions";
import { valueChildren } from "./shapes";
import { isFunctionNode, type SyntaxNode } from "./syntax";

const NAME_TYPES: ReadonlySet<string> = new Set(["Identifier", "JSXIdentifier"]);
const KEYED_TYPES = new Set(["Property", "MethodDefinition", "PropertyDefinition"]);
const JSX_TYPES = new Set(["JSXElement", "JSXFragment"]);
const JSX_MARK = "<>";
const JSX_NAMES = ["React", "h", "Fragment", "createElement", "jsx", "jsxs"];
const JSX_PRAGMA = /@jsx(?:Frag)?\s+([\w$]+)/g;

const isPlainKey = ({ node, child }: { node: SyntaxNode; child: SyntaxNode }): boolean =>
  Reflect.get(node, "computed") === false &&
  ((node.type === "MemberExpression" && Reflect.get(node, "property") === child) ||
    (KEYED_TYPES.has(node.type) && Reflect.get(node, "key") === child));

export const referencesIn = ({ node }: { node: SyntaxNode }): string[] => [
  ...(NAME_TYPES.has(node.type) ? [String(Reflect.get(node, "name"))] : []),
  ...valueChildren({ node })
    .children.filter((child) => !isPlainKey({ node, child }))
    .flatMap((child) => referencesIn({ node: child })),
];

export const jsxNamesOf = ({
  nodes,
  pragmas,
}: {
  nodes: SyntaxNode[];
  pragmas: string[];
}): { jsxNames: string[] } => {
  const imports = nodes.filter(({ type }) => type === "ImportDeclaration");
  const references = Map.groupBy(
    nodes.filter((node) => !imports.includes(node)).flatMap((node) => referencesIn({ node })),
    (name) => name,
  );
  return {
    jsxNames: [
      ...JSX_NAMES,
      ...pragmas.flatMap((text) => [...text.matchAll(JSX_PRAGMA)].map(([, name]) => name)),
      ...imports.flatMap((node) => referencesIn({ node })).filter((name) => !references.has(name)),
      ...[...references].filter(([, found]) => found.length === 1).map(([name]) => name),
    ],
  };
};

export const usedNames = ({
  node,
  jsxNames,
}: {
  node: SyntaxNode;
  jsxNames: string[];
}): { names: ReadonlySet<string> } => {
  const namesIn = (current: SyntaxNode): string[] => [
    ...(NAME_TYPES.has(current.type) ? [String(Reflect.get(current, "name"))] : []),
    ...(JSX_TYPES.has(current.type) ? [JSX_MARK] : []),
    ...childNodes({ node: current })
      .children.filter(
        (child) =>
          !isPlainKey({ node: current, child }) &&
          !(isFunctionNode(current) && Reflect.get(current, "body") === child),
      )
      .flatMap(namesIn),
  ];
  const names = new Set(namesIn(node));
  return { names: names.has(JSX_MARK) ? new Set([...names, ...jsxNames]) : names };
};
