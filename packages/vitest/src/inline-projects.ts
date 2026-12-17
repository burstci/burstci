import { z } from "zod";

const pluginEntrySchema = z.custom<object | boolean | null | undefined>(() => true);
export const inlineProjectSchema = z.looseObject({
  plugins: z.array(pluginEntrySchema).optional(),
});
const projectsConfigSchema = z.object({
  test: z.object({ projects: z.array(pluginEntrySchema).default([]) }).default({ projects: [] }),
});
const burstciPluginSchema = z.object({ name: z.literal("burstci") });

export const inlineProjects = ({ config }: { config: object }): { projects: object[] } => ({
  projects: projectsConfigSchema
    .parse(config)
    .test.projects.filter((entry): entry is object => inlineProjectSchema.safeParse(entry).success),
});

export const includesBurstci = ({ plugins }: { plugins: z.infer<typeof pluginEntrySchema>[] }) =>
  plugins
    .flat(Number.POSITIVE_INFINITY)
    .some((plugin) => burstciPluginSchema.safeParse(plugin).success);
