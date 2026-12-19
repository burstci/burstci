import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { JestConfig } from "./shared-state";

const TRANSFORMER_PATH = path.join(__dirname, "transformer.js");

const transformerCopy = ({ recordingDirectory }: { recordingDirectory: string }) => {
  const directory = path.join(recordingDirectory, "transformers");
  const filePath = path.join(directory, `${randomUUID()}.js`);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(filePath, `module.exports = require(${JSON.stringify(TRANSFORMER_PATH)});\n`);
  return { filePath };
};

export const wrappedTransforms = ({
  transform,
  rootDir,
  recordingDirectory,
}: {
  transform: JestConfig["transform"];
  rootDir: string;
  recordingDirectory: string;
}): { transform?: JestConfig["transform"] } =>
  transform === undefined
    ? {}
    : {
        transform: Object.fromEntries(
          Object.entries(transform).map(([pattern, entry]) => {
            const [name, options] = typeof entry === "string" ? [entry, {}] : entry;
            const resolved = require.resolve(name.replace("<rootDir>", rootDir), {
              paths: [rootDir],
            });
            return [
              pattern,
              [
                transformerCopy({ recordingDirectory }).filePath,
                { burstciTransformer: resolved, burstciOptions: options },
              ],
            ];
          }),
        ),
      };
