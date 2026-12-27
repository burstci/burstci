import { parseSync } from "oxc-parser/src-js/index.js";
import { attempt } from "../failure";
import { type FunctionNode, isFunctionNode, isSyntaxNode, type SyntaxNode } from "./syntax";

export { parseSync };

export const childNodes = ({ node }: { node: object }): { children: SyntaxNode[] } => ({
  children: Object.values(node)
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .filter((value) => typeof value === "object" && isSyntaxNode(value)),
});

export type FoundFunction = { node: FunctionNode; owner?: FunctionNode };

export const functionNodes = ({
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

export const parsedFunctions = ({
  filePath,
  source,
  findsMeaninglessCode = false,
}: {
  filePath: string;
  source: string;
  findsMeaninglessCode?: boolean;
}) => {
  const parsed = attempt({
    run: () => parseSync(filePath, source, { showSemanticErrors: findsMeaninglessCode }),
  });
  const { program, comments } =
    parsed.kind === "succeeded" && parsed.value.errors.length === 0
      ? parsed.value
      : { program: undefined, comments: [] };
  return {
    program,
    comments,
    functions: program ? functionNodes({ node: program }).functions : [],
  };
};

export type ParsedFunctions = ReturnType<typeof parsedFunctions>;
