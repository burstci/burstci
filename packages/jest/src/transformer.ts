import { z } from "zod";
import { recordingTransform, recordingTransformAsync } from "./transform-recording";

type TransformArgument = string | object | undefined;
type Method = (...args: TransformArgument[]) => TransformArgument;

const wrapperConfigSchema = z.object({
  burstciTransformer: z.string(),
  burstciOptions: z.looseObject({}),
});

const promiseSchema = z.custom<Promise<object>>((value) => value instanceof Promise);

const methodOf = ({ target, name }: { target: object; name: string }): { method?: Method } => {
  const value = Reflect.get(target, name);
  return {
    method:
      typeof value === "function"
        ? (...args: TransformArgument[]) => Reflect.apply(value, target, args)
        : undefined,
  };
};

const wrapTransformer = ({ transformer, options }: { transformer: object; options: object }) => {
  const withOptions = ({ args }: { args: TransformArgument[] }): TransformArgument[] => [
    args[0],
    args[1],
    { ...Object(args[2]), transformerConfig: options },
  ];
  const { method: process } = methodOf({ target: transformer, name: "process" });
  const { method: processAsync } = methodOf({ target: transformer, name: "processAsync" });
  return {
    canInstrument: Reflect.get(transformer, "canInstrument"),
    ...(process && {
      process: (...args: TransformArgument[]) =>
        recordingTransform({
          filename: String(args[1]),
          run: () => process(...withOptions({ args })),
        }),
    }),
    ...(processAsync && {
      processAsync: (...args: TransformArgument[]) =>
        recordingTransformAsync({
          filename: String(args[1]),
          run: async () => processAsync(...withOptions({ args })),
        }),
    }),
  };
};

const wrapLater = async ({ pending, options }: { pending: Promise<object>; options: object }) =>
  wrapTransformer({ transformer: await pending, options });

export const createTransformer = (config: object) => {
  const { burstciTransformer, burstciOptions } = wrapperConfigSchema.parse(config);
  const loaded: object = require(burstciTransformer);
  const candidate: object = Reflect.get(loaded, "default") ?? loaded;
  const { method: create } = methodOf({ target: candidate, name: "createTransformer" });
  const transformer = create ? Object(create(burstciOptions)) : candidate;
  const pending = promiseSchema.safeParse(transformer);
  return pending.success
    ? wrapLater({ pending: pending.data, options: burstciOptions })
    : wrapTransformer({ transformer, options: burstciOptions });
};
