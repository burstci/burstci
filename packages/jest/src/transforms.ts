import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { configuredTransform } from "./configured-transform";
import { followsOutsideLoads } from "./outside-loads";
import { resolveFromRoot } from "./resolve-from-root";
import type { JestConfig } from "./shared-state";

const TRANSFORMER_PATH = path.join(__dirname, "transformer.js");
const PLAIN_SCRIPT_PATTERN = "\\.[cm]?jsx?$";
const TYPE_CHECKING_TRANSFORMER = /[\\/](ts-jest|jest-preset-angular)[\\/]/;

type TransformEntry = NonNullable<JestConfig["transform"]>[string];

const isolatedModulesSchema = z.looseObject({ isolatedModules: z.literal(true) });

const transformerCopy = ({ recordingDirectory }: { recordingDirectory: string }) => {
  const directory = path.join(recordingDirectory, "transformers");
  const filePath = path.join(directory, `${randomUUID()}.js`);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(filePath, `module.exports = require(${JSON.stringify(TRANSFORMER_PATH)});\n`);
  return { filePath };
};

const checksTypes = ({
  transformer,
  options,
  project,
}: {
  transformer: string;
  options: object;
  project: JestConfig;
}): boolean =>
  TYPE_CHECKING_TRANSFORMER.test(transformer) &&
  ![options, project.globals?.["ts-jest"]].some(
    (settings) => isolatedModulesSchema.safeParse(settings).success,
  );

export const wrappedTransforms = ({
  project,
  rootDir,
  recordingDirectory,
}: {
  project: JestConfig;
  rootDir: string;
  recordingDirectory: string;
}): { transform?: JestConfig["transform"] } => {
  const { transform, babelJestFile } = configuredTransform({ project, rootDir });
  if (transform === undefined) return {};
  const wrapped = ({ settings }: { settings: object }): TransformEntry => [
    transformerCopy({ recordingDirectory }).filePath,
    { ...settings },
  ];
  const entries = Object.entries(transform).map(([pattern, entry]) => {
    const [name, options] = typeof entry === "string" ? [entry, {}] : entry;
    const resolved =
      name === "babel-jest" && babelJestFile
        ? babelJestFile
        : resolveFromRoot({ name, rootDir }).resolved;
    return [
      pattern,
      wrapped({
        settings: {
          burstciTransformer: resolved,
          burstciOptions: options,
          burstciAddsProbes:
            followsOutsideLoads && !checksTypes({ transformer: resolved, options, project }),
        },
      }),
    ] as const;
  });
  const passThrough =
    babelJestFile === undefined || Object.hasOwn(transform, PLAIN_SCRIPT_PATTERN)
      ? []
      : [
          [
            PLAIN_SCRIPT_PATTERN,
            wrapped({ settings: { burstciAddsProbes: followsOutsideLoads } }),
          ] as const,
        ];
  return { transform: Object.fromEntries([...entries, ...passThrough]) };
};
