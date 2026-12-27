import { childNodes } from "./parsed-functions";
import { valueChildren } from "./shapes";
import { isFunctionNode, type SyntaxNode } from "./syntax";

const NAME_TYPES = new Set(["Identifier", "JSXIdentifier"]);
const KEYED_TYPES = new Set(["Property", "MethodDefinition", "PropertyDefinition"]);

const isPlainKey = ({ node, child }: { node: SyntaxNode; child: SyntaxNode }): boolean =>
  Reflect.get(node, "computed") === false &&
  ((node.type === "MemberExpression" && Reflect.get(node, "property") === child) ||
    (KEYED_TYPES.has(node.type) && Reflect.get(node, "key") === child));

const namesIn = ({ node }: { node: SyntaxNode }): string[] => [
  ...(NAME_TYPES.has(node.type) ? [String(Reflect.get(node, "name"))] : []),
  ...childNodes({ node })
    .children.filter(
      (child) =>
        !isPlainKey({ node, child }) &&
        !(isFunctionNode(node) && Reflect.get(node, "body") === child),
    )
    .flatMap((child) => namesIn({ node: child })),
];

export const usedNames = ({ node }: { node: SyntaxNode }): { names: Set<string> } => ({
  names: new Set(namesIn({ node })),
});

export const loadedNames = ({ nodes }: { nodes: SyntaxNode[] }): { names: Set<string> } => {
  const namesOf = (node: SyntaxNode): string[] => [
    ...(NAME_TYPES.has(node.type) ? [String(Reflect.get(node, "name"))] : []),
    ...valueChildren({ node })
      .children.filter((child) => !isPlainKey({ node, child }))
      .flatMap(namesOf),
  ];
  return {
    names: new Set(nodes.filter(({ type }) => type !== "ImportDeclaration").flatMap(namesOf)),
  };
};
