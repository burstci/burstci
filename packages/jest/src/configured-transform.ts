import { createRequire } from "node:module";
import path from "node:path";
import { attempt } from "@burstci/core";
import { type JestConfig, jestConfigSchema } from "./shared-state";
import { foundJestCore } from "./version-check";

const DEFAULT_PATTERN = "\\.[jt]sx?$";
const PLAIN_SCRIPT_PATTERN = "\\.[cm]?jsx?$";

const babelJest = ({ coreFile }: { coreFile: string }) => ({
  file: createRequire(createRequire(coreFile).resolve("jest-config")).resolve("babel-jest"),
});

const presetTransform = ({ preset, rootDir }: { preset: string; rootDir: string }) => {
  const name = preset.replace("<rootDir>", rootDir);
  const loaded = attempt({
    run: () => {
      const settings: object = createRequire(path.join(rootDir, "jest.config.js"))(
        name.startsWith(".") ? name : path.join(name, "jest-preset"),
      );
      return jestConfigSchema.parse(Reflect.get(settings, "default") ?? settings).transform;
    },
  });
  return loaded.kind === "succeeded"
    ? { readable: true, transform: loaded.value }
    : { readable: false, transform: undefined };
};

export const configuredTransform = ({
  project,
  rootDir,
}: {
  project: JestConfig;
  rootDir: string;
}): { transform?: JestConfig["transform"]; unmatchedPattern?: string; babelJestFile?: string } => {
  const { preset, transform } = project;
  const { coreFile } = foundJestCore();
  const inherited = preset
    ? presetTransform({ preset, rootDir })
    : { readable: true, transform: undefined };
  if (!inherited.readable || coreFile === undefined) return { transform };
  const { file: babelJestFile } = babelJest({ coreFile });
  return {
    transform:
      transform || inherited.transform
        ? { ...transform, ...inherited.transform, ...transform }
        : { [DEFAULT_PATTERN]: babelJestFile },
    unmatchedPattern: PLAIN_SCRIPT_PATTERN,
    babelJestFile,
  };
};
