import { z } from "zod";
import { textHash } from "../text-hash";
import { targetNames } from "./bound-names";
import { importStates } from "./import-states";
import { childNodes, functionNodes, type ParsedFunctions } from "./parsed-functions";
import { isPrimitive, isPure, type Scope } from "./purity";
import { holdsDecorator, isTypeOnly, shapeHash } from "./shapes";
import type { SyntaxNode } from "./syntax";

export const statementSchema = z.object({
  hash: z.string(),
  textHash: z.string(),
  pure: z.boolean(),
  names: z.array(z.string()),
  exports: z.array(z.string()),
  functionCount: z.number().int().nonnegative(),
});

export type Statement = z.infer<typeof statementSchema>;

const PRAGMA =
  /@(?:jsx|jest|vitest|vite|swc|babel|preserve)|[@#]__|webpack|turbopack|istanbul|\b[cv]8\b/;

export const pragmasOf = ({ comments }: Pick<ParsedFunctions, "comments">) => ({
  pragmas: comments.map(({ value }) => value).filter((text) => PRAGMA.test(text)),
});

type Exported = { local?: string; name: string };

type Description = {
  node: SyntaxNode;
  declared: string[];
  exported: Exported[];
  values: Array<SyntaxNode | null>;
  hoisted: boolean;
  constant?: boolean;
  separable: boolean;
};

const nameOf = (node: object): string => {
  const outer: object | undefined = Reflect.get(node, "left");
  return outer ? nameOf(outer) : (Reflect.get(node, "name") ?? Reflect.get(node, "value"));
};

const declarationOf = ({
  node,
}: {
  node: SyntaxNode;
}): Pick<Description, "declared" | "values" | "hoisted" | "constant" | "separable"> => {
  const identifier: SyntaxNode | null = Reflect.get(node, "id") ?? null;
  const declared = identifier ? [nameOf(identifier)] : [];
  if (node.type === "FunctionDeclaration")
    return { declared, values: [], hoisted: true, separable: true };
  if (node.type === "VariableDeclaration") {
    const declarators: SyntaxNode[] = Reflect.get(node, "declarations");
    const targets: SyntaxNode[] = declarators.map((declarator) => Reflect.get(declarator, "id"));
    return {
      declared: targets.flatMap((target) => targetNames({ target }).names),
      values: declarators.map((declarator) => Reflect.get(declarator, "init")),
      hoisted: false,
      constant: Reflect.get(node, "kind") === "const",
      separable:
        ["const", "let", "var"].includes(Reflect.get(node, "kind")) &&
        targets.every(({ type }) => type === "Identifier"),
    };
  }
  return { declared, values: [node], hoisted: false, separable: true };
};

const describe = (node: SyntaxNode): Description => {
  const declaration: SyntaxNode | null = Reflect.get(node, "declaration") ?? null;
  const specifiers: object[] = Reflect.get(node, "specifiers") ?? [];
  if (node.type === "ExportDefaultDeclaration" && declaration) {
    const described = declarationOf({ node: declaration });
    return { node, ...described, exported: [{ local: described.declared[0], name: "default" }] };
  }
  if (node.type === "ExportNamedDeclaration" && declaration) {
    const described = declarationOf({ node: declaration });
    return {
      node,
      ...described,
      exported: described.declared.map((name) => ({ local: name, name })),
    };
  }
  if (node.type === "ExportNamedDeclaration")
    return {
      node,
      declared: [],
      exported: specifiers.map((specifier) => ({
        local: nameOf(Reflect.get(specifier, "local")),
        name: nameOf(Reflect.get(specifier, "exported")),
      })),
      values: [],
      hoisted: false,
      separable: Reflect.get(node, "source") === null,
    };
  if (node.type === "ImportDeclaration")
    return {
      node,
      declared: specifiers.map((specifier) => nameOf(Reflect.get(specifier, "local"))),
      exported: [],
      values: [],
      hoisted: false,
      separable: false,
    };
  return { node, ...declarationOf({ node }), exported: [] };
};

const isDescribedPure = ({
  description: { declared, exported, values, separable },
  scope,
}: {
  description: Description;
  scope: Scope;
}): boolean =>
  separable &&
  (declared.length > 0 || exported.length > 0) &&
  exported.every(({ local }) => local === undefined || scope.declared.has(local)) &&
  values.every((value) => isPure({ node: value, scope }));

export type DescribedStatement = { node: SyntaxNode; statement: Statement };

export const describedStatements = ({
  program,
  source,
}: {
  program: NonNullable<ParsedFunctions["program"]>;
  source: string;
}): { described: DescribedStatement[]; keepsTypes: boolean } => {
  const { children } = childNodes({ node: program });
  const keepsTypes = children.some((node) => holdsDecorator({ node }));
  const nodes = children.filter((node) => keepsTypes || !isTypeOnly(node));
  const descriptions = nodes.map(describe);
  const declared = new Set(descriptions.flatMap((description) => description.declared));
  const pure = new Set(
    descriptions.filter(({ hoisted }) => hoisted).flatMap((description) => description.declared),
  );
  const primitive = new Set<string>();
  const scope = { declared, pure, primitive };
  const { importedState } = importStates({ nodes });
  const described = descriptions.map((description) => {
    const { node, exported } = description;
    const isStatementPure = isDescribedPure({ description, scope });
    if (isStatementPure)
      description.declared.forEach((name) => {
        pure.add(name);
        if (
          description.constant &&
          description.values.every((value) => value !== null && isPrimitive({ node: value, scope }))
        )
          primitive.add(name);
      });
    return {
      node,
      statement: {
        hash: textHash({
          text: [shapeHash({ value: node, keepsTypes }).hash, ...importedState({ node })].join(" "),
        }).hash,
        textHash: textHash({ text: source.slice(node.start, node.end) }).hash,
        pure: isStatementPure,
        names: description.declared,
        exports: exported.map(({ name }) => name),
        functionCount: functionNodes({ node: { node } }).functions.length,
      },
    };
  });
  return { described, keepsTypes };
};
