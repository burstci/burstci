import path from "node:path";
import { z } from "zod";

const COVERAGE_ARGUMENT = /^--coverage(\.enabled)?(=(?!false$).*)?$/;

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

export const readUserConfig = ({ config }: { config: object }) => {
  const { root, test } = userConfigSchema.parse(config);
  return {
    root: path.resolve(root ?? process.cwd()),
    userTest: test,
    coverageEnabled:
      test.coverage?.enabled === true ||
      process.argv.some((argument) => COVERAGE_ARGUMENT.test(argument)),
  };
};
