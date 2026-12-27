import path from "node:path";
import { version } from "vitest/node";
import { z } from "zod";

const COVERAGE_ARGUMENT = /^--coverage(\.enabled)?(=(?!false$).*)?$/;
const VITEST_COMMAND = /[\\/]vitest(\.mjs)?$/;
const FIRST_MAJOR_WITH_COMMAND_LINE_CONFIG = 5;

const userConfigSchema = z.object({
  root: z.string().optional(),
  test: z
    .object({
      exclude: z.array(z.string()).optional().catch(undefined),
      dir: z.string().optional(),
      coverage: z.object({ enabled: z.boolean().optional() }).optional().catch(undefined),
    })
    .default({}),
});

const projectPluginsSchema = z.object({
  plugins: z.array(z.custom<object | undefined>(() => true)).default([]),
});
const projectPluginSchema = z.object({ name: z.string().startsWith("vitest:project") });

const seesWholeConfig = ({ config }: { config: object }): boolean => {
  const isProjectConfig = projectPluginsSchema
    .parse(config)
    .plugins.flat(Number.POSITIVE_INFINITY)
    .some((plugin) => projectPluginSchema.safeParse(plugin).success);
  const seesOptions =
    Number.parseInt(version, 10) >= FIRST_MAJOR_WITH_COMMAND_LINE_CONFIG ||
    VITEST_COMMAND.test(process.argv[1]);
  return !isProjectConfig && seesOptions;
};

export const readUserConfig = ({ config }: { config: object }) => {
  const { root, test } = userConfigSchema.parse(config);
  return {
    root: path.resolve(root ?? process.cwd()),
    userTest: test,
    mayMeasureCoverage:
      !seesWholeConfig({ config }) ||
      test.coverage?.enabled === true ||
      process.argv.some((argument) => COVERAGE_ARGUMENT.test(argument)),
  };
};
