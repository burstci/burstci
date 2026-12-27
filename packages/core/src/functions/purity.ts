import { unwrapped } from "./shapes";
import { isFunctionNode, type SyntaxNode } from "./syntax";

const PLAIN_OPERATORS = /^(?:[-+*/%|&^<>]|\*\*|<<|>>>?|[<>]=|[!=]==?)$/;
const CONSTANT_NAMES = new Set(["undefined", "NaN", "Infinity"]);
const ERROR_CLASSES = new Set(["Error", "TypeError", "RangeError"]);

export type Scope = {
  declared: ReadonlySet<string>;
  pure: ReadonlySet<string>;
  primitive: ReadonlySet<string>;
};

const field = ({ node, key }: { node: SyntaxNode; key: string }): { child: SyntaxNode } => ({
  child: Reflect.get(node, key),
});

const fields = ({ node, key }: { node: SyntaxNode; key: string }): { children: SyntaxNode[] } => ({
  children: Reflect.get(node, key),
});

const isPlainLiteral = ({ node }: { node: SyntaxNode }): boolean =>
  ["string", "number", "boolean"].includes(typeof Reflect.get(node, "value"));

export const isPrimitive = ({
  node: wrapped,
  scope,
}: {
  node: SyntaxNode;
  scope: Scope;
}): boolean => {
  const { node } = unwrapped({ node: wrapped });
  if (node.type === "Literal") return isPlainLiteral({ node });
  if (node.type === "Identifier") return scope.primitive.has(Reflect.get(node, "name"));
  if (node.type === "TemplateLiteral")
    return fields({ node, key: "expressions" }).children.every((child) =>
      isPrimitive({ node: child, scope }),
    );
  if (node.type === "UnaryExpression")
    return (
      ["-", "+", "!", "~"].includes(Reflect.get(node, "operator")) &&
      isPrimitive({ node: field({ node, key: "argument" }).child, scope })
    );
  return (
    node.type === "BinaryExpression" &&
    PLAIN_OPERATORS.test(Reflect.get(node, "operator")) &&
    ["left", "right"].every((key) => isPrimitive({ node: field({ node, key }).child, scope }))
  );
};

const hasPlainKey = ({ node, scope }: { node: SyntaxNode; scope: Scope }): boolean =>
  Reflect.get(node, "computed") !== true ||
  isPrimitive({ node: field({ node, key: "key" }).child, scope });

const isPureMember = ({ node, scope }: { node: SyntaxNode; scope: Scope }): boolean =>
  fields({ node, key: "decorators" }).children.length === 0 &&
  hasPlainKey({ node, scope }) &&
  (node.type === "MethodDefinition" ||
    (node.type === "PropertyDefinition" &&
      (Reflect.get(node, "static") !== true ||
        isPure({ node: field({ node, key: "value" }).child, scope }))));

const isPureClass = ({ node, scope }: { node: SyntaxNode; scope: Scope }): boolean => {
  const parent: SyntaxNode | null = Reflect.get(node, "superClass");
  const parentName = parent ? Reflect.get(parent, "name") : undefined;
  const { child: body } = field({ node, key: "body" });
  return (
    (!parent || (ERROR_CLASSES.has(parentName) && !scope.declared.has(parentName))) &&
    fields({ node, key: "decorators" }).children.length === 0 &&
    fields({ node: body, key: "body" }).children.every((member) =>
      isPureMember({ node: member, scope }),
    )
  );
};

const isKnownName = ({ name, scope }: { name: string; scope: Scope }): boolean =>
  scope.pure.has(name) || (CONSTANT_NAMES.has(name) && !scope.declared.has(name));

export const isPure = ({
  node: wrapped,
  scope,
}: {
  node: SyntaxNode | null;
  scope: Scope;
}): boolean => {
  if (!wrapped) return true;
  const { node } = unwrapped({ node: wrapped });
  const areAllPure = (key: string) =>
    fields({ node, key }).children.every((child) => isPure({ node: child, scope }));
  if (isFunctionNode(node) || node.type === "Literal" || isPrimitive({ node, scope })) return true;
  switch (node.type) {
    case "Identifier":
      return isKnownName({ name: Reflect.get(node, "name"), scope });
    case "ArrayExpression":
      return areAllPure("elements");
    case "ObjectExpression":
      return areAllPure("properties");
    case "Property":
      return (
        hasPlainKey({ node, scope }) && isPure({ node: field({ node, key: "value" }).child, scope })
      );
    case "ConditionalExpression":
      return ["test", "consequent", "alternate"].every((key) =>
        isPure({ node: field({ node, key }).child, scope }),
      );
    case "LogicalExpression":
      return ["left", "right"].every((key) => isPure({ node: field({ node, key }).child, scope }));
    case "ClassDeclaration":
    case "ClassExpression":
      return isPureClass({ node, scope });
    default:
      return isPureBuiltIn({ node, scope });
  }
};

const isPureBuiltIn = ({ node, scope }: { node: SyntaxNode; scope: Scope }) => {
  const { child: callee } = field({ node, key: "callee" });
  if (node.type !== "NewExpression" || !callee || scope.declared.has(Reflect.get(callee, "name")))
    return false;
  const { children: parameters } = fields({ node, key: "arguments" });
  return (
    ["Set", "Map", "WeakMap", "WeakSet"].includes(Reflect.get(callee, "name")) &&
    (parameters.length === 0 ||
      (Reflect.get(callee, "name") === "Set" &&
        parameters.length === 1 &&
        unwrapped({ node: parameters[0] }).node.type === "ArrayExpression" &&
        isPure({ node: parameters[0], scope })))
  );
};
