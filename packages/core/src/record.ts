import { z } from "zod";
import { functionMapSchema } from "./functions/function-map";

const pathList = z.array(z.string()).default([]);

export const testDependenciesSchema = z.object({
  readFiles: pathList,
  checkedPaths: pathList,
  listedDirectories: pathList,
  commands: pathList,
  packages: pathList,
  instrumentedFiles: pathList,
});

export type TestDependencies = z.infer<typeof testDependenciesSchema>;

export const FORMAT_VERSION = 6;

export const UNRECORDED_SUBPROCESS = "unrecorded subprocess";

export const TRANSFORM_TARGET_PREFIX = "transform:";

const functionIndices = z.array(z.number().int().nonnegative());

export const callsSchema = z.record(z.string(), functionIndices);

export type Calls = z.infer<typeof callsSchema>;

export const recordSchema = z.object({
  formatVersion: z.literal(FORMAT_VERSION),
  commitSha: z.string(),
  createdAt: z.string(),
  project: z.string(),
  tests: z.record(z.string(), testDependenciesSchema),
  global: testDependenciesSchema,
  generatedFiles: z.record(z.string(), testDependenciesSchema),
  failedTests: z.array(z.string()),
  durationsMs: z.record(z.string(), z.number()),
  tree: z.record(z.string(), z.string()),
  pnpmVersions: z.record(z.string(), z.record(z.string(), z.array(z.string()))),
  packageJsonResolveFields: z.record(z.string(), z.record(z.string(), z.json())),
  tsconfigTexts: z.record(z.string(), z.string()),
  functionMaps: z.record(z.string(), functionMapSchema).default({}),
  calls: z.record(z.string(), callsSchema).default({}),
  missCheckTotals: z
    .object({
      checkedRuns: z.number().int().nonnegative(),
      runsWithFailures: z.number().int().nonnegative(),
      missedTests: z.number().int().nonnegative(),
    })
    .optional(),
});

export type RecordData = z.infer<typeof recordSchema>;

export type MissCheckTotals = NonNullable<RecordData["missCheckTotals"]>;

export const DEPENDENCY_FIELDS = {
  read: "readFiles",
  exists: "checkedPaths",
  list: "listedDirectories",
  command: "commands",
  package: "packages",
  load: "readFiles",
} as const;

const DEPENDENCY_KINDS = [
  "read",
  "exists",
  "list",
  "command",
  "package",
  "write",
  "load",
  "module",
] as const;

export type DependencyKind = (typeof DEPENDENCY_KINDS)[number];

const dependencyEntrySchema = z
  .string()
  .transform((text) => ({
    kind: text.slice(0, text.indexOf(":")),
    filePath: text.slice(text.indexOf(":") + 1),
  }))
  .pipe(z.object({ kind: z.enum(DEPENDENCY_KINDS), filePath: z.string() }));

export type DependencyEntry = z.infer<typeof dependencyEntrySchema>;

export const recordingLineSchema = z.object({
  tests: z.array(z.string()),
  dependencies: z.array(dependencyEntrySchema),
  calls: callsSchema.optional(),
  functionMaps: z.record(z.string(), functionMapSchema).optional(),
  sourceHashes: z.record(z.string(), z.string()).optional(),
});
