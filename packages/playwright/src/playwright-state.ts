import { defineEnvironment, planSchema } from "@burstci/core";
import { z } from "zod";

export const SERVER_MARK = "__burstci_server__";
const optionalText = z.string().optional();

export const playwrightEnvironment = defineEnvironment({
  shape: {
    BURSTCI_PLAYWRIGHT_STATE_FILE: optionalText,
    BURSTCI_RECORDING_DIRECTORY: optionalText,
    BURSTCI_CURRENT_TESTS: optionalText,
    BURSTCI_GIT_AT_START: optionalText,
    BURSTCI_REPOSITORY_ROOT: optionalText,
    BURSTCI_RECORDER_HOOK: optionalText,
    NODE_OPTIONS: z.string().default(""),
    PW_TEST_SOURCE_TRANSFORM: optionalText,
    PW_TEST_SOURCE_TRANSFORM_SCOPE: optionalText,
    CI: optionalText,
  },
});

export const playwrightStateSchema = z.object({
  root: z.string(),
  project: z.string(),
  mode: planSchema.shape.mode,
  runAll: z.boolean(),
  shouldRecord: z.boolean(),
  reason: z.string(),
  skippedTests: z.array(z.string()),
  recordCommitSha: z.string().optional(),
  recordingDirectory: z.string().optional(),
  configDirectory: z.string(),
});

export type PlaywrightState = z.infer<typeof playwrightStateSchema>;
