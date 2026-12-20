import path from "node:path";
import { resolveFromRoot } from "./resolve-from-root";
import type { JestConfig } from "./shared-state";
import { foundJestCore, packageSchema } from "./version-check";

const RUNTIME_PATH = path.join(__dirname, "runtime.js");
const FIRST_VERSION_WITH_RUNTIME_OPTION = 28;

type JestRuntime =
  | { kind: "loaded"; runtimeFile: string; major: number }
  | { kind: "outside-jest" };

export const loadedJestRuntime = (): { jestRuntime: JestRuntime } => {
  const { coreFile } = foundJestCore();
  if (coreFile === undefined) return { jestRuntime: { kind: "outside-jest" } };
  const runnerPackage = require.resolve("jest-runner/package.json", {
    paths: [path.dirname(coreFile)],
  });
  const runtimePackage = require.resolve("jest-runtime/package.json", {
    paths: [path.dirname(runnerPackage)],
  });
  const { version } = packageSchema.parse(require(runtimePackage));
  return {
    jestRuntime: {
      kind: "loaded",
      runtimeFile: require.resolve("jest-runtime", { paths: [path.dirname(runtimePackage)] }),
      major: Number.parseInt(version, 10),
    },
  };
};

export const wrappedRuntime = ({
  project,
  rootDir,
  jestRuntime,
}: {
  project: JestConfig;
  rootDir: string;
  jestRuntime: JestRuntime;
}) => {
  if (jestRuntime.kind === "outside-jest") return {};
  const configured = project.runtime ?? project.moduleLoader;
  const original =
    configured === undefined
      ? jestRuntime.runtimeFile
      : resolveFromRoot({ name: configured, rootDir }).resolved;
  return {
    ...(jestRuntime.major < FIRST_VERSION_WITH_RUNTIME_OPTION
      ? { moduleLoader: RUNTIME_PATH }
      : { runtime: RUNTIME_PATH }),
    testEnvironmentOptions: { ...project.testEnvironmentOptions, burstciRuntime: original },
  };
};
