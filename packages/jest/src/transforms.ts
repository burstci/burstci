import path from "node:path";
import { resolveFromRoot } from "./resolve-from-root";
import type { JestConfig } from "./shared-state";

const TRANSFORMER_PATH = path.join(__dirname, "transformer.js");

export const wrappedTransforms = ({
  transform,
  rootDir,
}: {
  transform: JestConfig["transform"];
  rootDir: string;
}): { transform?: JestConfig["transform"] } =>
  transform === undefined
    ? {}
    : {
        transform: Object.fromEntries(
          Object.entries(transform).map(([pattern, entry]) => {
            const [name, options] = typeof entry === "string" ? [entry, {}] : entry;
            const { resolved } = resolveFromRoot({ name, rootDir });
            return [
              pattern,
              [TRANSFORMER_PATH, { burstciTransformer: resolved, burstciOptions: options }],
            ];
          }),
        ),
      };
