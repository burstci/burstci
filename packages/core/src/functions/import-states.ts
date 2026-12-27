import { boundNames } from "./bound-names";
import { valueChildren } from "./shapes";
import type { SyntaxNode } from "./syntax";
import { referencesIn } from "./used-names";

export const importStates = ({ nodes }: { nodes: SyntaxNode[] }) => {
  const imports = nodes.filter(({ type }) => type === "ImportDeclaration");
  const users = (imports.length > 0 ? nodes : [])
    .filter((node) => !imports.includes(node))
    .map((node) => ({ node, references: referencesIn({ node }) }));
  const bound = new Set(users.flatMap(({ node }) => boundNames({ node }).names));
  const stateOf = (name: string): string[] => {
    const using = users.filter(({ references }) => references.includes(name));
    if (using.length === 0) return [];
    return bound.has(name) ? [name, ...using.flatMap(({ references }) => references)] : [name];
  };
  const importedState = ({ node }: { node: SyntaxNode }): string[] => {
    const specifiers: SyntaxNode[] = Reflect.get(node, "specifiers") ?? [];
    const { children } = valueChildren({ node });
    const isErased = specifiers.length > 0 && !specifiers.some((child) => children.includes(child));
    return [
      ...(isErased ? ["types only"] : []),
      ...(node.type === "ImportDeclaration"
        ? specifiers.flatMap((specifier) =>
            stateOf(String(Reflect.get(Reflect.get(specifier, "local"), "name"))),
          )
        : []),
    ];
  };
  return { importedState };
};
