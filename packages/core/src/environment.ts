import { z } from "zod";

const optionalText = z.string().optional();

export const defineEnvironment = <Shape extends z.ZodRawShape>({ shape }: { shape: Shape }) => {
  const schema = z.object(shape);
  const read = ({
    environment = process.env,
  }: {
    environment?: Record<string, string | undefined>;
  } = {}): { values: z.infer<typeof schema> } => ({ values: schema.parse(environment) });
  const write = ({
    values,
  }: {
    values: Partial<Record<Extract<keyof Shape, string>, string | undefined>>;
  }) => {
    Object.entries(values).forEach(([name, value]) => {
      if (value === undefined) Reflect.deleteProperty(process.env, name);
      else process.env[name] = value;
    });
  };
  return { read, write };
};

export const modeSchema = z.enum(["select", "all"]);

export const coreEnvironment = defineEnvironment({
  shape: {
    BURSTCI_MODE: modeSchema.optional().catch(undefined),
    BURSTCI_STORE_DIRECTORY: optionalText,
    BURSTCI_RECORDING_DIRECTORY: optionalText,
    BURSTCI_CURRENT_TESTS: optionalText,
    CI: optionalText,
    GITHUB_ACTIONS: optionalText,
    GITHUB_EVENT_NAME: optionalText,
    GITHUB_STEP_SUMMARY: optionalText,
    NODE_OPTIONS: z.string().default(""),
  },
});
