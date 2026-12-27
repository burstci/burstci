import { constructible, installProbes, withRecorder } from "@burstci/core";
import { z } from "zod";
import { activate, deactivate, readingModule } from "./file-hooks";
import { closeOpenRuntime, trackOpenRuntime } from "./open-runtime";
import { writeRecording } from "./recording-file";
import { jestRecordingEnvironment } from "./shared-state";
import { createTestRecording } from "./test-recording";

type RuntimeConstructor = new (...args: Array<object | string>) => object;
type Runtime = { teardown: () => void };

const configSchema = z.looseObject({
  testEnvironmentOptions: z.looseObject({ burstciRuntime: z.string() }),
});
const environmentSchema = z.looseObject({
  global: z.looseObject({
    process: z.looseObject({
      env: z.custom<NodeJS.ProcessEnv>((value) => typeof value === "object" && value !== null),
    }),
  }),
});
const sandboxSchema = z.object({
  global: z.custom<object>((value) => typeof value === "object" && value !== null),
});
const readFileSchema = z.custom<(filePath: string) => string>(
  (value) => typeof value === "function",
);
const runtimeConstructorSchema = z.custom<RuntimeConstructor>(
  (value) => typeof value === "function",
);
const runtimeSchema = z.custom<Runtime>(
  (value) =>
    typeof value === "object" &&
    value !== null &&
    typeof Reflect.get(value, "teardown") === "function",
);

const loadRuntime = ({ file }: { file: string }) => {
  const loaded: object = require(file);
  return {
    OriginalRuntime: runtimeConstructorSchema.parse(
      Reflect.get(loaded, "__esModule") ? Reflect.get(loaded, "default") : loaded,
    ),
  };
};

const environmentVariablesFor = ({ testPath }: { testPath: string }) => {
  const { values } = jestRecordingEnvironment.read();
  return {
    NODE_OPTIONS: withRecorder({ nodeOptions: values.NODE_OPTIONS }).nodeOptions,
    BURSTCI_CURRENT_TESTS: testPath,
  };
};

const restoreVariables = ({ saved }: { saved: Map<string, string | undefined> }) => {
  saved.forEach((value, key) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  });
};

const createRuntime = ({ args }: { args: Array<object | string> }) => {
  const { testEnvironmentOptions } = configSchema.parse(args[0]);
  const testPath = z.string().parse(args[6]);
  const { OriginalRuntime } = loadRuntime({ file: testEnvironmentOptions.burstciRuntime });
  const recording = createTestRecording();
  const savedVariables = new Map<string, string | undefined>();
  trackOpenRuntime({
    close: () => {
      deactivate({ recorder: recording });
      restoreVariables({ saved: savedVariables });
    },
  });
  activate({ recorder: recording });
  const sandboxVariables = environmentSchema.parse(args[1]).global.process.env;
  installProbes({ ...recording, scope: sandboxSchema.parse(args[1]).global });
  Object.entries(environmentVariablesFor({ testPath })).forEach(([key, value]) => {
    savedVariables.set(key, process.env[key]);
    process.env[key] = value;
    sandboxVariables[key] = value;
  });
  const runtime = runtimeSchema.parse(Reflect.construct(OriginalRuntime, args));
  const { teardown } = runtime;
  const { data: readFile } = readFileSchema.safeParse(Reflect.get(runtime, "readFile"));
  if (readFile)
    Object.defineProperty(runtime, "readFile", {
      configurable: true,
      value: (filePath: string) =>
        readingModule({ run: () => Reflect.apply(readFile, runtime, [filePath]) }),
    });
  return Object.defineProperty(runtime, "teardown", {
    configurable: true,
    value: () => {
      closeOpenRuntime();
      writeRecording({ testPath, recording });
      Reflect.apply(teardown, runtime, []);
    },
  });
};

export = constructible({ create: createRuntime });
