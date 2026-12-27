import { functionProbes, guarded, takesProbes } from "@burstci/core";
import { z } from "zod";

type Node = { type: string };
type Template = (text: string, options: { placeholderPattern: false }) => () => Node;
type Babel = {
  template: { statement: Template; expression: Template };
  types: { sequenceExpression: (expressions: Node[]) => Node };
};
type SourceFile = {
  ast: { program: { body: Node[] } };
  code: string;
  opts: { filename?: string };
};

const objectSchema = z.custom<object>((value) => value instanceof Object);
const blockSchema = z.custom<{ body: Node[] }>(
  (value) => value instanceof Object && Reflect.get(value, "type") === "BlockStatement",
);
const isNode = (value: object | null): value is Node =>
  typeof value === "object" && value !== null && typeof Reflect.get(value, "type") === "string";
const functionSchema = z.looseObject({
  body: z.looseObject({
    type: z.string(),
    start: z.number(),
    extra: z.looseObject({ parenStart: z.number().optional() }).optional(),
  }),
});

const nodesIn = ({ node }: { node: object }): { nodes: object[] } => ({
  nodes: [
    node,
    ...Object.values(node)
      .flat()
      .filter(isNode)
      .flatMap((child) => nodesIn({ node: child }).nodes),
  ],
});

const PLAIN = { placeholderPattern: false } as const;

const addProbes = ({ babel, file }: { babel: Babel; file: SourceFile }) => {
  const filePath = String(file.opts.filename);
  if (!takesProbes({ filePath })) return;
  const { calls, loads } = functionProbes({ filePath, source: file.code });
  const bodies = new Map(
    nodesIn({ node: file.ast.program }).nodes.flatMap((node) => {
      if (!isNode(Reflect.get(node, "body"))) return [];
      const { data } = functionSchema.safeParse(node);
      return data ? [[data.body.extra?.parenStart ?? data.body.start, node] as const] : [];
    }),
  );
  const targets = calls.map(({ bodyStart, probe }) => ({
    node: objectSchema.parse(bodies.get(bodyStart)),
    probe,
  }));
  targets.forEach(({ node, probe }) => {
    const block = blockSchema.safeParse(Reflect.get(node, "body"));
    if (block.success) block.data.body.unshift(babel.template.statement(probe, PLAIN)());
    else
      Reflect.set(
        node,
        "body",
        babel.types.sequenceExpression([
          babel.template.expression(probe, PLAIN)(),
          Reflect.get(node, "body"),
        ]),
      );
  });
  file.ast.program.body.push(...loads.map((probe) => babel.template.statement(probe, PLAIN)()));
};

const probePlugin = (babel: Babel) => ({
  name: "burstci-probes",
  visitor: {},
  pre: (file: SourceFile) =>
    guarded({
      label: "adding call probes to a test helper",
      run: () => addProbes({ babel, file }),
      fallback: undefined,
    }),
});

export = probePlugin;
