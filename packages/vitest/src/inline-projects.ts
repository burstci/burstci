import { z } from "zod";

type PluginEntry = object | boolean | null | undefined;

const pluginEntrySchema = z.custom<PluginEntry>(() => true);
const inlineProjectSchema = z.looseObject({ plugins: z.array(pluginEntrySchema).default([]) });
const projectsConfigSchema = z.object({
  test: z.object({ projects: z.array(pluginEntrySchema).default([]) }).default({ projects: [] }),
});
export const PROJECT_PLUGIN_NAME = "burstci:project";
const burstciPluginSchema = z.object({ name: z.enum(["burstci", PROJECT_PLUGIN_NAME]) });

export const includesBurstci = ({ plugins }: { plugins: readonly PluginEntry[] }) =>
  plugins
    .flat(Number.POSITIVE_INFINITY)
    .some((plugin) => burstciPluginSchema.safeParse(plugin).success);

export const inlineProjectsWithoutBurstci = ({
  config,
}: {
  config: object;
}): { projects: { project: object; plugins: PluginEntry[] }[] } => ({
  projects: projectsConfigSchema.parse(config).test.projects.flatMap((project) => {
    const parsed = inlineProjectSchema.safeParse(project);
    return parsed.success &&
      project instanceof Object &&
      !includesBurstci({ plugins: parsed.data.plugins })
      ? [{ project, plugins: parsed.data.plugins }]
      : [];
  }),
});
