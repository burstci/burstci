import path from "node:path";
import { z } from "zod";
import type { JestConfig } from "./shared-state";

const RUNTIME_PATH = path.join(__dirname, "runtime.js");
const JEST_CORE_BUILD = `${path.sep}@jest${path.sep}core${path.sep}build${path.sep}`;
const FIRST_VERSION_WITH_RUNTIME_OPTION = 28;
const packageSchema = z.looseObject({ version: z.string() });

const jestRuntime = () => {
  const coreFile = z
    .string()
    .parse(Object.keys(require.cache).find((file) => file.includes(JEST_CORE_BUILD)));
  const runnerPackage = require.resolve("jest-runner/package.json", {
    paths: [path.dirname(coreFile)],
  });
  const runtimePackage = require.resolve("jest-runtime/package.json", {
    paths: [path.dirname(runnerPackage)],
  });
  const { version } = packageSchema.parse(require(runtimePackage));
  return {
    runtimeFile: require.resolve("jest-runtime", { paths: [path.dirname(runtimePackage)] }),
    major: Number.parseInt(version, 10),
  };
};

export const wrappedRuntime = ({ project, rootDir }: { project: JestConfig; rootDir: string }) => {
  const { runtimeFile, major } = jestRuntime();
  const configured = project.runtime ?? project.moduleLoader;
  const original =
    configured === undefined
      ? runtimeFile
      : require.resolve(configured.replace("<rootDir>", rootDir), { paths: [rootDir] });
  return {
    ...(major < FIRST_VERSION_WITH_RUNTIME_OPTION
      ? { moduleLoader: RUNTIME_PATH }
      : { runtime: RUNTIME_PATH }),
    testEnvironmentOptions: { ...project.testEnvironmentOptions, burstciRuntime: original },
  };
};
