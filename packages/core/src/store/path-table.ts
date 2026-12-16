import { z } from "zod";
import { parseJson } from "../parse-json";
import { FORMAT_VERSION, type RecordData, recordSchema, type TestDependencies } from "../record";

const pathNumbers = z.array(z.number().int().nonnegative()).default([]);

const storedDependenciesSchema = z.object({
  readFiles: pathNumbers,
  checkedPaths: pathNumbers,
  listedDirectories: pathNumbers,
  commands: pathNumbers,
  packages: pathNumbers,
  instrumentedFiles: pathNumbers,
});

type StoredDependencies = z.infer<typeof storedDependenciesSchema>;

const DEPENDENCY_FIELD_NAMES = [
  "readFiles",
  "checkedPaths",
  "listedDirectories",
  "commands",
  "packages",
  "instrumentedFiles",
] as const;

const storedRecordSchema = recordSchema
  .extend({
    paths: z.array(z.string()),
    tests: z.record(z.string(), storedDependenciesSchema),
    global: storedDependenciesSchema,
    generatedFiles: z.record(z.string(), storedDependenciesSchema),
  })
  .refine((stored) =>
    [...Object.values(stored.tests), stored.global, ...Object.values(stored.generatedFiles)].every(
      (dependencies) =>
        DEPENDENCY_FIELD_NAMES.every((fieldName) =>
          dependencies[fieldName].every((pathNumber) => pathNumber < stored.paths.length),
        ),
    ),
  );

const mapDependencies = <Input, Output>({
  dependencies,
  convert,
}: {
  dependencies: Record<(typeof DEPENDENCY_FIELD_NAMES)[number], Input[]>;
  convert: (value: Input) => Output;
}): Record<(typeof DEPENDENCY_FIELD_NAMES)[number], Output[]> => ({
  readFiles: dependencies.readFiles.map(convert),
  checkedPaths: dependencies.checkedPaths.map(convert),
  listedDirectories: dependencies.listedDirectories.map(convert),
  commands: dependencies.commands.map(convert),
  packages: dependencies.packages.map(convert),
  instrumentedFiles: dependencies.instrumentedFiles.map(convert),
});

const mapEntries = <Input, Output>({
  entries,
  convert,
}: {
  entries: Record<string, Input>;
  convert: (value: Input) => Output;
}): Record<string, Output> =>
  Object.fromEntries(Object.entries(entries).map(([key, value]) => [key, convert(value)]));

export const storedRecordText = ({ record }: { record: RecordData }): { text: string } => {
  const allDependencies = [
    ...Object.values(record.tests),
    record.global,
    ...Object.values(record.generatedFiles),
  ];
  const paths = [
    ...new Set(
      allDependencies.flatMap((dependencies) =>
        DEPENDENCY_FIELD_NAMES.flatMap((fieldName) => dependencies[fieldName]),
      ),
    ),
  ];
  const pathNumberOf: Record<string, number> = Object.fromEntries(
    paths.map((filePath, pathNumber) => [filePath, pathNumber]),
  );
  const toStored = (dependencies: TestDependencies): StoredDependencies =>
    mapDependencies({
      dependencies,
      convert: (filePath: string) => pathNumberOf[filePath],
    });
  return {
    text: JSON.stringify({
      ...record,
      formatVersion: FORMAT_VERSION,
      paths,
      tests: mapEntries({ entries: record.tests, convert: toStored }),
      global: toStored(record.global),
      generatedFiles: mapEntries({ entries: record.generatedFiles, convert: toStored }),
    }),
  };
};

export const readStoredRecord = ({
  text,
}: {
  text: string;
}): { record: RecordData | undefined } => {
  const { value: stored } = parseJson({ text, schema: storedRecordSchema });
  if (stored === undefined) return { record: undefined };
  const { paths, ...rest } = stored;
  const toPaths = (dependencies: StoredDependencies): TestDependencies =>
    mapDependencies({ dependencies, convert: (pathNumber: number) => paths[pathNumber] });
  return {
    record: {
      ...rest,
      tests: mapEntries({ entries: stored.tests, convert: toPaths }),
      global: toPaths(stored.global),
      generatedFiles: mapEntries({ entries: stored.generatedFiles, convert: toPaths }),
    },
  };
};
