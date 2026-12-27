import { z } from "zod";
import type { FunctionNode } from "./syntax";

export const CALL_PROBE_NAME = "__burstciCall";

export const LOAD_PROBE_NAME = "__burstciLoad";

export type Insertion = { offset: number; text: string };

const probeOf = ({ name, args }: { name: string; args: Array<string | number> }) =>
  `(globalThis.Reflect.get(globalThis,"${name}")||globalThis.Boolean)(${args.map((argument) => JSON.stringify(argument)).join(",")})`;

export const callProbeOf = ({ filePath, index }: { filePath: string; index: number }) =>
  probeOf({ name: CALL_PROBE_NAME, args: [filePath, index] });

const loadProbeOf = ({ filePath, sourceHash }: { filePath: string; sourceHash: string }) =>
  probeOf({ name: LOAD_PROBE_NAME, args: [filePath, sourceHash] });

export const shownIndexOf = ({ index }: { index: number }): number => -1 - index;

const directiveSchema = z.object({ directive: z.string(), end: z.number() });

const directivesEnd = ({ body }: { body: object }): { end?: number } => ({
  end: z
    .array(z.looseObject({}))
    .parse(Reflect.get(body, "body"))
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
      offset: directivesEnd({ body: node.body }).end ?? node.body.start + 1,
      text: `;${probe};`,
    },
  ];
};

export const loadInsertionsOf = ({
  filePath,
  sourceHash,
  program,
}: {
  filePath: string;
  sourceHash: string;
  program?: { body: Array<{ end: number }> };
}): Array<Insertion & { probe: string }> => {
  const offset = program?.body.at(-1)?.end;
  const probe = loadProbeOf({ filePath, sourceHash });
  return offset === undefined ? [] : [{ offset, probe, text: `;${probe};` }];
};
