import { parseSync } from "oxc-parser/src-js/index.js";
import { attempt } from "../failure";
import { type FunctionNode, isFunctionNode, isSyntaxNode, type SyntaxNode } from "./syntax";

export { parseSync };

export const childNodes = ({ node }: { node: object }): { children: SyntaxNode[] } => ({
  children: Object.values(node)
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .filter((value) => typeof value === "object" && isSyntaxNode(value)),
});

export type FoundFunction = { node: FunctionNode; nestedCount: number };

export const functionNodes = ({ node }: { node: object }): { functions: FoundFunction[] } => ({
  functions: childNodes({ node }).children.flatMap((child) => {
    const { functions } = functionNodes({ node: child });
    return isFunctionNode(child)
      ? [{ node: child, nestedCount: functions.length }, ...functions]
      : functions;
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
