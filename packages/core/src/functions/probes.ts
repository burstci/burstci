import { z } from "zod";
import type { FunctionNode } from "./syntax";

export const CALL_PROBE_NAME = "__burstciCall";

export const LOAD_PROBE_NAME = "__burstciLoad";

export type Insertion = { offset: number; text: string };

const probeOf = ({ name, args }: { name: string; args: Array<string | number> }) =>
  `globalThis.Reflect.get(globalThis,"${name}")?.(${args.map((argument) => JSON.stringify(argument)).join(",")})`;

export const callProbeOf = ({ filePath, index }: { filePath: string; index: number }) =>
  probeOf({ name: CALL_PROBE_NAME, args: [filePath, index] });

const directiveSchema = z.object({ directive: z.string(), end: z.number() });

const directivesEnd = ({ block }: { block: object }): { end?: number } => ({
  end: z
    .array(z.looseObject({}))
    .parse(Reflect.get(block, "body"))
    .flatMap((statement) => {
      const directive = directiveSchema.safeParse(statement);
      return directive.success ? [directive.data] : [];
    })
    .at(-1)?.end,
});

export const callInsertionsOf = ({
  filePath,
  node,
  index,
}: {
  filePath: string;
  node: FunctionNode;
  index: number;
}): Insertion[] => {
  const probe = callProbeOf({ filePath, index });
  if (node.body.type !== "BlockStatement")
    return [
      { offset: node.body.start, text: `(${probe},` },
      { offset: node.body.end, text: ")" },
    ];
  return [
    {
      offset: directivesEnd({ block: node.body }).end ?? node.body.start + 1,
      text: `;${probe};`,
    },
  ];
};

const hashbangSchema = z.object({ hashbang: z.object({ end: z.number() }) });

export const loadInsertionsOf = ({
  filePath,
  program,
}: {
  filePath: string;
  program: object;
}): Insertion[] => {
  const probe = probeOf({ name: LOAD_PROBE_NAME, args: [filePath] });
  const { end } = directivesEnd({ block: program });
  if (end !== undefined) return [{ offset: end, text: `;${probe};` }];
  const { data } = hashbangSchema.safeParse(program);
  return [{ offset: data?.hashbang.end ?? 0, text: data ? `\n;${probe};` : `;${probe};` }];
};
