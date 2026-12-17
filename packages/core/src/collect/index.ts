import fs from "node:fs";
import path from "node:path";
import { type Failure, failureSchema } from "../failure";
import { parseJson } from "../parse-json";
import {
  DEPENDENCY_FIELDS,
  recordingLineSchema,
  type TestDependencies,
  TRANSFORM_TARGET_PREFIX,
  testDependenciesSchema,
} from "../record";
import { FAILURE_FILE_EXTENSION } from "../recorder/writer";
import {
  createDependencyNormalizer,
  type NormalizedDependency,
  realPathOrSelf,
} from "./normalize-dependency";
import { GLOBAL_TARGET, targetKey } from "./targets";

type Attribution = { target: string; dependency: NormalizedDependency };

const readLines = ({ filePath }: { filePath: string }) =>
  fs
    .readFileSync(filePath, "utf8")
    .split("\n")
    .flatMap((text) => {
      const { value } = parseJson({ text, schema: recordingLineSchema });
      return value ? [value] : [];
    });

const readFailures = ({
  directory,
  fileNames,
}: {
  directory: string;
  fileNames: string[];
}): { failures: Failure[] } => {
  const failures = fileNames
    .filter((fileName) => fileName.endsWith(FAILURE_FILE_EXTENSION))
    .flatMap((fileName) =>
      fs
        .readFileSync(path.join(directory, fileName), "utf8")
        .split("\n")
        .flatMap((text) => {
          const { value } = parseJson({ text, schema: failureSchema });
          return value ? [value] : [];
        }),
    );
  return { failures: [...new Map(failures.map((failure) => [failure.label, failure])).values()] };
};

const isRecordedDependency = (
  dependency: NormalizedDependency,
): dependency is NormalizedDependency & { kind: keyof typeof DEPENDENCY_FIELDS } =>
  dependency.kind !== "write";

const toTestDependencies = ({
  dependencies,
}: {
  dependencies: Iterable<NormalizedDependency>;
}): { testDependencies: TestDependencies } => {
  const recorded = [...dependencies].filter(isRecordedDependency);
  const plainReads = new Set(
    recorded.filter(({ kind }) => kind === "read").map(({ value }) => value),
  );
  const entries = [
    ...recorded.map(({ kind, value }) => [DEPENDENCY_FIELDS[kind], value] as const),
    ...recorded
      .filter(({ kind, value }) => kind === "load" && !plainReads.has(value))
      .map(({ value }) => ["instrumentedFiles", value] as const),
  ];
  const groups = Map.groupBy(entries, ([field]) => field);
  return {
    testDependencies: testDependenciesSchema.parse(
      Object.fromEntries(
        [...groups].map(([field, pairs]) => [
          field,
          [...new Set(pairs.map(([, value]) => value))].sort(),
        ]),
      ),
    ),
  };
};

const collectProcess = ({
  filePath,
  root,
  normalize,
}: {
  filePath: string;
  root: string;
  normalize: ReturnType<typeof createDependencyNormalizer>["normalize"];
}) => {
  const lines = readLines({ filePath }).map((line, lineIndex) => ({
    lineIndex,
    targets: line.tests.filter((test) => test !== ""),
    dependencies: line.dependencies.flatMap((entry) => {
      const result = normalize({ entry });
      return result.kind === "kept" ? [result.dependency] : [];
    }),
  }));
  const dependenciesWithLine = lines
    .flatMap(({ lineIndex, dependencies }) =>
      dependencies.map((dependency) => ({ lineIndex, dependency })),
    )
    .map((entry, order) => ({ ...entry, order }));
  const firstWriteOrder = new Map(
    dependenciesWithLine
      .filter(({ dependency }) => dependency.kind === "write")
      .reverse()
      .map(({ dependency, order }) => [dependency.value, order] as const),
  );
  const writtenBefore = ({ value, order }: { value: string; order: number }) =>
    (firstWriteOrder.get(value) ?? order) < order;
  const lastLineOfTarget = new Map(
    lines.flatMap(({ lineIndex, targets }) =>
      (targets.length === 0 ? [GLOBAL_TARGET] : targets).map(
        (target) => [targetKey({ target, root }).key, lineIndex] as const,
      ),
    ),
  );
  const attributions = [...lastLineOfTarget].flatMap(([target, lastLine]) => {
    return dependenciesWithLine
      .filter(({ lineIndex }) => lineIndex <= lastLine)
      .filter(
        ({ dependency, order }) =>
          dependency.kind !== "write" &&
          !(
            (dependency.kind === "read" || dependency.kind === "load") &&
            writtenBefore({ value: dependency.value, order })
          ),
      )
      .map(({ dependency }): Attribution => ({ target, dependency }));
  });
  const all = dependenciesWithLine.map(({ dependency }) => dependency);
  const isRead = ({ kind }: NormalizedDependency) => kind === "read" || kind === "load";
  const readValues = new Set(all.filter(isRead).map(({ value }) => value));
  const generated = all
    .filter(({ kind, value }) => kind === "write" && !readValues.has(value))
    .flatMap(({ value: writtenFile }) =>
      all
        .filter(
          (dependency) =>
            (isRead(dependency) && dependency.value !== writtenFile) ||
            dependency.kind === "package",
        )
        .map((dependency): Attribution => ({ target: writtenFile, dependency })),
    );
  return { attributions, generated };
};

const byTarget = ({ attributions }: { attributions: Attribution[] }) => {
  const groups = Map.groupBy(attributions, ({ target }) => target);
  return new Map(
    [...groups].map(([target, targetAttributions]) => [
      target,
      toTestDependencies({
        dependencies: targetAttributions.map(({ dependency }) => dependency),
      }).testDependencies,
    ]),
  );
};

export const collectRecording = ({
  directory,
  root,
}: {
  directory: string;
  root: string;
}): {
  tests: Record<string, TestDependencies>;
  global: TestDependencies;
  generatedFiles: Record<string, TestDependencies>;
  failures: Failure[];
} => {
  const { realPath: realRoot } = realPathOrSelf({ filePath: root });
  const { normalize } = createDependencyNormalizer({ root: realRoot });
  const fileNames = fs.readdirSync(directory);
  const processes = fileNames
    .filter((fileName) => fileName.endsWith(".jsonl"))
    .map((fileName) =>
      collectProcess({ filePath: path.join(directory, fileName), root: realRoot, normalize }),
    );
  const targets = byTarget({ attributions: processes.flatMap(({ attributions }) => attributions) });
  const generated = byTarget({ attributions: processes.flatMap(({ generated }) => generated) });
  const isTransform = ({ target }: { target: string }) =>
    target.startsWith(TRANSFORM_TARGET_PREFIX);
  const transformed = [...targets]
    .filter(([target]) => isTransform({ target }))
    .map(([target, dependencies]) => [target.slice(TRANSFORM_TARGET_PREFIX.length), dependencies]);
  return {
    tests: Object.fromEntries(
      [...targets].filter(([target]) => target !== GLOBAL_TARGET && !isTransform({ target })),
    ),
    global: targets.get(GLOBAL_TARGET) ?? testDependenciesSchema.parse({}),
    generatedFiles: Object.fromEntries([...generated, ...transformed]),
    failures: readFailures({ directory, fileNames }).failures,
  };
};
