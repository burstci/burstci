import { defineEnvironment } from "@burstci/core";
import { z } from "zod";

export const jestEnvironment = defineEnvironment({
  shape: {
    BURSTCI_JEST_STATE_FILE: z.string().default(""),
    BURSTCI_RECORDING_DIRECTORY: z.string().optional(),
  },
});

export const jestRecordingEnvironment = defineEnvironment({
  shape: {
    BURSTCI_RECORDING_DIRECTORY: z.string(),
    NODE_OPTIONS: z.string().default(""),
  },
});

const transformEntrySchema = z.union([z.string(), z.tuple([z.string(), z.looseObject({})])]);

export const jestConfigSchema = z.looseObject({
  collectCoverage: z.boolean().optional(),
  preset: z.string().nullish(),
  globals: z.looseObject({ "ts-jest": z.looseObject({}).optional() }).optional(),
  transform: z.record(z.string(), transformEntrySchema).optional(),
  rootDir: z.string().optional(),
  testPathIgnorePatterns: z.array(z.string()).optional(),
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
