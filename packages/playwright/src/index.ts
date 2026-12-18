import path from "node:path";
import { type Mode, modeOptionSchema } from "@burstci/core";
import type { ReporterDescription } from "@playwright/test";
import { z } from "zod";
import { decide } from "./decide";
import { type PlaywrightState, playwrightEnvironment } from "./playwright-state";

const grepSchema = z.union([z.instanceof(RegExp), z.array(z.instanceof(RegExp))]);
const reporterSchema = z.union([
  z.string(),
  z.array(z.custom<ReporterDescription>((value) => Array.isArray(value))),
]);

const projectSchema = z.looseObject({
  name: z.string().optional(),
  testDir: z.string().optional(),
  dependencies: z.array(z.string()).optional(),
  teardown: z.string().optional(),
  grepInvert: grepSchema.optional(),
});

const configSchema = z.looseObject({
  testDir: z.string().optional(),
  grepInvert: grepSchema.optional(),
  reporter: reporterSchema.optional(),
  projects: z.array(projectSchema).optional(),
});

type Project = z.infer<typeof projectSchema>;

const escapeRegExp = ({ text }: { text: string }) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const asList = <Item>({ value }: { value?: Item | Item[] }): { values: Item[] } => {
  if (value === undefined) return { values: [] };
  return { values: Array.isArray(value) ? value : [value] };
};

const callerDirectory = (): { directory: string } => {
  const packageDirectory = path.dirname(__dirname);
  const file = String(new Error().stack)
    .split("\n")
    .slice(2)
    .map((line) => line.match(/(?:\(|at )((?:file:\/\/)?\/[^():]+):\d+:\d+\)?$/)?.[1])
    .find((candidate) => candidate !== undefined && !candidate.startsWith(packageDirectory));
  return { directory: file ? path.dirname(file.replace(/^file:\/\//, "")) : process.cwd() };
};

const skipPattern = ({
  state,
  testDirectory,
}: {
  state: PlaywrightState;
  testDirectory: string;
}): { pattern?: RegExp } => {
  const relativeFiles = state.skippedTests
    .map((testFile) => path.relative(testDirectory, path.join(state.root, testFile)))
    .filter((relativeFile) => !relativeFile.startsWith(".."));
  if (relativeFiles.length === 0) return {};
  const alternatives = relativeFiles.map(
    (relativeFile) =>
      `(?:^|\\s)${escapeRegExp({ text: relativeFile.split(path.sep).join("/") })}(?:\\s|$)`,
  );
  return { pattern: new RegExp(alternatives.join("|")) };
};

const reportersWithBurstci = ({
  reporter,
}: {
  reporter?: z.infer<typeof reporterSchema>;
}): { reporters: ReporterDescription[] } => {
  const ownReporter: ReporterDescription = [path.join(__dirname, "reporter.js")];
  if (reporter === undefined)
    return { reporters: [[playwrightEnvironment.read().values.CI ? "dot" : "list"], ownReporter] };
  if (typeof reporter === "string") return { reporters: [[reporter], ownReporter] };
  return { reporters: [...reporter, ownReporter] };
};

const optionsSchema = z
  .object({ rootDir: z.string().optional(), mode: modeOptionSchema })
  .prefault({});

const burstci = <Config extends object>(
  config: Config,
  options: { rootDir?: string; mode: Mode },
): Config => {
  const { rootDir, mode: modeOption } = optionsSchema.parse(options);
  const configDirectory = rootDir ?? callerDirectory().directory;
  const { state } = decide({ configDirectory, modeOption });
  const parsed = configSchema.parse(config);
  const setupProjects = new Set(
    (parsed.projects ?? []).flatMap((project) => [
      ...(project.dependencies ?? []),
      ...(project.teardown ? [project.teardown] : []),
    ]),
  );
  const rootTestDirectory = path.resolve(configDirectory, parsed.testDir ?? ".");
  const narrowed = <Target extends Project>(
    target: Target,
    inherited?: z.infer<typeof grepSchema>,
  ): Target => {
    const testDirectory = target.testDir
      ? path.resolve(configDirectory, target.testDir)
      : rootTestDirectory;
    const { pattern } = skipPattern({ state, testDirectory });
    if (!pattern) return target;
    return {
      ...target,
      grepInvert: [...asList({ value: target.grepInvert ?? inherited }).values, pattern],
    };
  };
  const shouldNarrow = !state.runAll && state.skippedTests.length > 0;
  const projects = parsed.projects?.map((project) =>
    shouldNarrow && !setupProjects.has(project.name ?? "")
      ? narrowed(project, parsed.grepInvert)
      : project,
  );
  const narrowedRoot = shouldNarrow && !projects?.length ? narrowed(parsed, undefined) : parsed;
  return {
    ...config,
    ...narrowedRoot,
    ...(projects ? { projects } : {}),
    reporter: reportersWithBurstci({ reporter: parsed.reporter }).reporters,
  };
};

export = burstci;
