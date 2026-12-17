import { TRANSFORM_TARGET_PREFIX, withCleanup } from "@burstci/core";
import { z } from "zod";
import { activate, deactivate } from "./file-hooks";
import { writeRecording } from "./recording-file";
import { transformEnvironment } from "./shared-state";

type TransformArgument = string | object | undefined;
type Method = (...args: TransformArgument[]) => object;

const DELEGATED_METHODS = ["processAsync", "getCacheKey", "getCacheKeyAsync"];

const wrapperConfigSchema = z.object({
  burstciTransformer: z.string(),
  burstciOptions: z.json(),
});

const methodOf = ({ target, name }: { target: object; name: string }): { method?: Method } => {
  const value = Reflect.get(target, name);
  return {
    method:
      typeof value === "function"
        ? (...args: TransformArgument[]) => Reflect.apply(value, target, args)
        : undefined,
  };
};

const loadTransformer = ({ config }: { config: object }) => {
  const { burstciTransformer, burstciOptions } = wrapperConfigSchema.parse(config);
  const loaded: object = require(burstciTransformer);
  const candidate: object = Reflect.get(loaded, "default") ?? loaded;
  const { method: create } = methodOf({ target: candidate, name: "createTransformer" });
  return {
    transformer: create ? create(Object(burstciOptions)) : candidate,
    options: burstciOptions,
  };
};

const recordingTransform = <Result>({
  filename,
  run,
}: {
  filename: string;
  run: () => Result;
}): Result => {
  const target = `${TRANSFORM_TARGET_PREFIX}${filename}`;
  const saved = transformEnvironment.read().values.BURSTCI_CURRENT_TESTS;
  const tests = [saved, target].filter((test): test is string => test !== undefined);
  transformEnvironment.write({ values: { BURSTCI_CURRENT_TESTS: tests.join("\n") } });
  const dependencies = new Set<string>();
  const environment = {
    record: ({ entry }: { entry: string }) => {
      dependencies.add(entry);
    },
  };
  activate({ environment });
  return withCleanup({
    run,
    cleanup: () => {
      deactivate({ environment });
      transformEnvironment.write({ values: { BURSTCI_CURRENT_TESTS: saved } });
      writeRecording({ testPath: target, dependencies });
    },
  });
};

export const createTransformer = (config: object) => {
  const { transformer, options } = loadTransformer({ config });
  const withOptions = ({ args }: { args: TransformArgument[] }): TransformArgument[] => [
    args[0],
    args[1],
    { ...Object(args[2]), transformerConfig: options },
  ];
  const delegated = DELEGATED_METHODS.flatMap((name) => {
    const { method } = methodOf({ target: transformer, name });
    return method
      ? [[name, (...args: TransformArgument[]) => method(...withOptions({ args }))] as const]
      : [];
  });
  return {
    ...Object.fromEntries(delegated),
    canInstrument: Reflect.get(transformer, "canInstrument"),
    process: (...args: TransformArgument[]) =>
      recordingTransform({
        filename: String(args[1]),
        run: (): object =>
          Reflect.apply(Reflect.get(transformer, "process"), transformer, withOptions({ args })),
      }),
  };
};
