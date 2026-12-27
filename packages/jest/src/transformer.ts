import { attempt, attemptAsync } from "@burstci/core";
import { z } from "zod";
import { followOutsideLoads } from "./outside-loads";
import { probedFor, withSourceMap } from "./probed-transform";
import { recordingTransform, recordingTransformAsync } from "./transform-recording";

type TransformArgument = string | object | undefined;
type Method = (...args: TransformArgument[]) => TransformArgument;
type Wrapping = { options: object; addsProbes: boolean };

const wrapperConfigSchema = z.object({
  burstciTransformer: z.string().optional(),
  burstciOptions: z.looseObject({}).default({}),
  burstciAddsProbes: z.boolean(),
});

const promiseSchema = z.custom<Promise<object>>((value) => value instanceof Promise);

followOutsideLoads();

const PASS_THROUGH = { process: (source: string) => ({ code: source }) };

const methodOf = ({ target, name }: { target: object; name: string }): { method?: Method } => {
  const value = Reflect.get(target, name);
  return {
    method:
      typeof value === "function"
        ? (...args: TransformArgument[]) => Reflect.apply(value, target, args)
        : undefined,
  };
};

const wrapTransformer = ({
  transformer,
  options,
  addsProbes,
}: Wrapping & { transformer: object }) => {
  const callsOf = ({ args }: { args: TransformArgument[] }) => {
    const [source, filename, transformOptions] = args;
    const original = [
      source,
      filename,
      { ...Object(transformOptions), transformerConfig: options },
    ];
    const { probed } = addsProbes
      ? probedFor({
          source: String(source),
          filename: String(filename),
          options: Object(transformOptions),
        })
      : {};
    return { filename: String(filename), original, probed };
  };
  const { method: process } = methodOf({ target: transformer, name: "process" });
  const { method: processAsync } = methodOf({ target: transformer, name: "processAsync" });
  return {
    canInstrument: Reflect.get(transformer, "canInstrument"),
    ...(process && {
      process: (...args: TransformArgument[]) => {
        const { filename, original, probed } = callsOf({ args });
        return recordingTransform({
          filename,
          run: () => {
            const result =
              probed && attempt({ run: () => process(probed.code, ...original.slice(1)) });
            return probed && result?.kind === "succeeded"
              ? withSourceMap({ result: result.value, probed })
              : process(...original);
          },
        });
      },
    }),
    ...(processAsync && {
      processAsync: (...args: TransformArgument[]) => {
        const { filename, original, probed } = callsOf({ args });
        return recordingTransformAsync({
          filename,
          run: async () => {
            const result =
              probed &&
              (await attemptAsync({
                run: async () => processAsync(probed.code, ...original.slice(1)),
              }));
            return probed && result?.kind === "succeeded"
              ? withSourceMap({ result: result.value, probed })
              : processAsync(...original);
          },
        });
      },
    }),
  };
};

const wrapLater = async ({ pending, ...wrapping }: Wrapping & { pending: Promise<object> }) =>
  wrapTransformer({ transformer: await pending, ...wrapping });

export const createTransformer = (config: object) => {
  const { burstciTransformer, burstciOptions, burstciAddsProbes } =
    wrapperConfigSchema.parse(config);
  const loaded: object =
    burstciTransformer === undefined ? PASS_THROUGH : require(burstciTransformer);
  const candidate: object = Reflect.get(loaded, "default") ?? loaded;
  const { method: create } = methodOf({ target: candidate, name: "createTransformer" });
  const transformer = create ? Object(create(burstciOptions)) : candidate;
  const wrapping = { options: burstciOptions, addsProbes: burstciAddsProbes };
  const pending = promiseSchema.safeParse(transformer);
  return pending.success
    ? wrapLater({ pending: pending.data, ...wrapping })
    : wrapTransformer({ transformer, ...wrapping });
};
