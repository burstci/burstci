import { defineEnvironment } from "@burstci/core";
import { z } from "zod";

export const jestEnvironment = defineEnvironment({
  shape: {
    BURSTCI_JEST_STATE_FILE: z.string().default(""),
    BURSTCI_RECORDER_PATH: z.string().optional(),
    BURSTCI_RECORDING_DIRECTORY: z.string().optional(),
  },
});

export const jestRecordingEnvironment = defineEnvironment({
  shape: {
    BURSTCI_RECORDER_PATH: z.string(),
    BURSTCI_RECORDING_DIRECTORY: z.string(),
    NODE_OPTIONS: z.string().default(""),
  },
});

export const transformEnvironment = defineEnvironment({
  shape: { BURSTCI_CURRENT_TESTS: z.string().optional() },
});

const transformEntrySchema = z.union([z.string(), z.tuple([z.string(), z.json()])]);

export const jestConfigSchema = z.looseObject({
  transform: z.record(z.string(), transformEntrySchema).optional(),
  rootDir: z.string().optional(),
  testPathIgnorePatterns: z.array(z.string()).optional(),
  testEnvironment: z.string().optional(),
  runtime: z.string().optional(),
  moduleLoader: z.string().optional(),
  testEnvironmentOptions: z.record(z.string(), z.json()).optional(),
  reporters: z.array(z.json()).optional(),
  projects: z.array(z.union([z.string(), z.looseObject({})])).optional(),
});

export type JestConfig = z.infer<typeof jestConfigSchema>;

export const jestStateSchema = z.object({
  root: z.string(),
  project: z.string(),
  shouldRecord: z.boolean(),
  recordingDirectory: z.string(),
  config: jestConfigSchema,
});

export type JestState = z.infer<typeof jestStateSchema>;
