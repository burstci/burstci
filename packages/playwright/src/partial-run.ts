import type {
  FullConfig,
  FullResult,
  Suite,
  TestCase,
  TestResult,
} from "@playwright/test/reporter";
import { z } from "zod";

const PARTIAL_ARGUMENT =
  /^(?:-g|--grep|--grep-invert|--last-failed|--only-changed|--test-list|--test-list-invert)(?:=|$)|^-g.|:\d+$/;

const onlySchema = z.object({ _only: z.literal(true) });
const patternsSchema = z.union([z.instanceof(RegExp), z.array(z.instanceof(RegExp))]);

const markedOnly = ({ entry }: { entry: TestCase | Suite }): boolean =>
  onlySchema.safeParse(entry).success ||
  (entry.parent !== undefined && markedOnly({ entry: entry.parent }));

const keepsEveryTest = ({ grep, grepInvert }: { grep: object; grepInvert: object | null }) => {
  const patterns = [patternsSchema.parse(grep)].flat();
  const inverted = [patternsSchema.nullable().parse(grepInvert) ?? []].flat();
  return patterns.every(({ source }) => source === ".*") && inverted.length === 0;
};

const didNotRun = ({ results }: { results: TestResult[] }): boolean =>
  results.length === 0 || results.at(-1)?.status === "interrupted";

export const ranPartOfFiles = ({
  config,
  result,
  tests,
}: {
  config?: FullConfig;
  result: FullResult;
  tests: TestCase[];
}): boolean =>
  config === undefined ||
  config.shard !== null ||
  ["interrupted", "timedout"].includes(result.status) ||
  process.argv.some((argument) => PARTIAL_ARGUMENT.test(argument)) ||
  ![config, ...config.projects].every(keepsEveryTest) ||
  tests.some((test) => didNotRun(test) || markedOnly({ entry: test }));
