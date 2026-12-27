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

export const gitAtStartEnvironment = defineEnvironment({
  shape: { BURSTCI_GIT_AT_START: z.string().default("") },
});

export const coreEnvironment = defineEnvironment({
  shape: {
    BURSTCI_RECORDING_DIRECTORY: optionalText,
    BURSTCI_CURRENT_TESTS: optionalText,
    BURSTCI_RECORDER_HOOK: optionalText,
    BURSTCI_RECORDER_PLUGIN: optionalText,
    CI: optionalText,
    GITHUB_ACTIONS: optionalText,
    GITHUB_STEP_SUMMARY: optionalText,
    GITHUB_SERVER_URL: z.string().default(""),
    GITHUB_REPOSITORY: z.string().default(""),
    GITHUB_WORKFLOW: z.string().default(""),
    GITHUB_JOB: z.string().default(""),
    GITHUB_RUN_ID: z.string().default(""),
    GITHUB_RUN_ATTEMPT: z.string().default(""),
    GITHUB_EVENT_NAME: z.string().default(""),
    GITHUB_REF: z.string().default(""),
    GITHUB_BASE_REF: z.string().default(""),
    GITHUB_HEAD_REF: z.string().default(""),
    NODE_OPTIONS: z.string().default(""),
  },
});
