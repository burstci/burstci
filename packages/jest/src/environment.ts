import fs from "node:fs";
import path from "node:path";
import { constructible } from "@burstci/core";
import { z } from "zod";
import { activate, deactivate } from "./file-hooks";
import { jestRecordingEnvironment } from "./shared-state";

const BUILT_IN_ENVIRONMENTS: Record<string, string> = {
  node: "jest-environment-node",
  jsdom: "jest-environment-jsdom",
};

const configSchema = z.looseObject({
  rootDir: z.string(),
  testEnvironmentOptions: z.looseObject({ burstciBaseEnvironment: z.string() }),
});
const contextSchema = z.looseObject({ testPath: z.string() });

type TestEnvironment = { setup: () => Promise<void>; teardown: () => Promise<void> };
type TestEnvironmentConstructor = new (...args: object[]) => object;

const environmentConstructorSchema = z.custom<TestEnvironmentConstructor>(
  (value) => typeof value === "function",
);
const testEnvironmentSchema = z.custom<TestEnvironment>(
  (value) =>
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "setup") === "function" &&
    typeof Reflect.get(value, "teardown") === "function",
);

const loadBaseEnvironment = ({ name, rootDir }: { name: string; rootDir: string }) => {
  const id = BUILT_IN_ENVIRONMENTS[name] ?? name;
  const loaded: object = require(require.resolve(id, { paths: [rootDir, process.cwd()] }));
  const found = [Reflect.get(loaded, "default"), Reflect.get(loaded, "TestEnvironment"), loaded]
    .map((candidate) => environmentConstructorSchema.safeParse(candidate))
    .find((candidate) => candidate.success);
  if (!found?.data) throw new Error(`burstci: cannot load test environment ${name}`);
  return { BaseEnvironment: found.data };
};

const projectConfigOf = ({ config }: { config?: object }) => ({
  projectConfig: configSchema.parse(
    config && "projectConfig" in config ? config.projectConfig : config,
  ),
});

const environmentVariablesFor = ({ testPath }: { testPath: string }) => {
  const { values } = jestRecordingEnvironment.read();
  return {
    NODE_OPTIONS: `${values.NODE_OPTIONS} --import=${values.BURSTCI_RECORDER_PATH}`.trim(),
    BURSTCI_CURRENT_TESTS: testPath,
  };
};

const restoreVariables = ({ saved }: { saved: Map<string, string | undefined> }) => {
  saved.forEach((value, key) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  });
};

const writeRecording = ({
  testPath,
  dependencies,
}: {
  testPath: string;
  dependencies: Set<string>;
}) => {
  const directory = jestRecordingEnvironment.read().values.BURSTCI_RECORDING_DIRECTORY;
  fs.mkdirSync(directory, { recursive: true });
  fs.appendFileSync(
    path.join(directory, `jest-${process.pid}-${Math.random().toString(36).slice(2)}.jsonl`),
    `${JSON.stringify({ tests: [testPath], dependencies: [...dependencies] })}\n`,
  );
};

const createEnvironment = ({ args }: { args: object[] }) => {
  const [config, context] = args;
  const { projectConfig } = projectConfigOf({ config });
  const { testPath } = contextSchema.parse(context);
  const { BaseEnvironment } = loadBaseEnvironment({
    name: projectConfig.testEnvironmentOptions.burstciBaseEnvironment,
    rootDir: projectConfig.rootDir,
  });
  const constructed = testEnvironmentSchema.safeParse(Reflect.construct(BaseEnvironment, args));
  if (!constructed.success)
    throw new Error("burstci: the base test environment has no setup or teardown");
  const environment = constructed.data;
  const { setup, teardown } = environment;
  const dependencies = new Set<string>();
  const savedVariables = new Map<string, string | undefined>();
  const active = {
    record: ({ entry }: { entry: string }) => {
      dependencies.add(entry);
    },
  };
  return Object.defineProperties(environment, {
    setup: {
      configurable: true,
      value: async () => {
        await Reflect.apply(setup, environment, []);
        await activate({ environment: active });
        Object.entries(environmentVariablesFor({ testPath })).forEach(([key, value]) => {
          savedVariables.set(key, process.env[key]);
          process.env[key] = value;
        });
      },
    },
    teardown: {
      configurable: true,
      value: async () => {
        deactivate({ environment: active });
        restoreVariables({ saved: savedVariables });
        writeRecording({ testPath, dependencies });
        await Reflect.apply(teardown, environment, []);
      },
    },
  });
};

export = constructible({ create: createEnvironment });
