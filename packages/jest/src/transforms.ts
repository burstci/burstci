import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { guarded } from "@burstci/core";
import type { JestConfig } from "./shared-state";

const TRANSFORMER_PATH = path.join(__dirname, "transformer.js");
const STUB_SOURCE = `module.exports = require(${JSON.stringify(TRANSFORMER_PATH)});\n`;
const STUB_DIRECTORY = path.join(
  os.tmpdir(),
  `burstci-jest-transformers-${createHash("sha256").update(TRANSFORMER_PATH).digest("hex").slice(0, 16)}`,
);

const stubPath = ({ index }: { index: number }): string => {
  const file = path.join(STUB_DIRECTORY, `${index}.cjs`);
  const temporary = `${file}.${process.pid}`;
  fs.writeFileSync(temporary, STUB_SOURCE);
  fs.renameSync(temporary, file);
  return file;
};

const transformerPaths = ({ count }: { count: number }): { paths?: string[] } =>
  guarded<{ paths?: string[] }>({
    label: "preparing one burstci transformer per Jest transform pattern",
    run: () => {
      fs.mkdirSync(STUB_DIRECTORY, { recursive: true });
      return {
        paths: [
          TRANSFORMER_PATH,
          ...Array.from({ length: count - 1 }, (_, offset) => stubPath({ index: offset + 1 })),
        ],
      };
    },
    fallback: {},
  });

export const wrappedTransforms = ({
  transform,
  rootDir,
}: {
  transform: JestConfig["transform"];
  rootDir: string;
}): { transform?: JestConfig["transform"] } => {
  if (transform === undefined) return {};
  const entries = Object.entries(transform);
  const { paths } = transformerPaths({ count: entries.length });
  if (paths === undefined) return {};
  return {
    transform: Object.fromEntries(
      entries.map(([pattern, entry], index) => {
        const [name, options] = typeof entry === "string" ? [entry, {}] : entry;
        const resolved = require.resolve(name.replace("<rootDir>", rootDir), {
          paths: [rootDir],
        });
        return [pattern, [paths[index], { burstciTransformer: resolved, burstciOptions: options }]];
      }),
    ),
  };
};
