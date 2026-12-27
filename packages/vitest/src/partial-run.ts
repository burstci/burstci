import { z } from "zod";

const LINE_FILTER = /\.[cm]?[jt]sx?:\d+$/;

const partialRunSchema = z.looseObject({
  isCancelling: z.boolean().optional(),
  config: z.looseObject({
    testNamePattern: z.instanceof(RegExp).optional(),
    tagsFilter: z.array(z.string()).optional(),
  }),
});

export const ranPartOfFiles = ({ vitest }: { vitest: object }): boolean => {
  const { isCancelling = false, config } = partialRunSchema.parse(vitest);
  return (
    isCancelling ||
    config.testNamePattern !== undefined ||
    (config.tagsFilter ?? []).length > 0 ||
    process.argv.some((argument) => LINE_FILTER.test(argument))
  );
};
