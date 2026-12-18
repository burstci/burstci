import { defineEnvironment, parseJson, planSchema } from "@burstci/core";
import { z } from "zod";

export const SERVER_MARK = "__burstci_server__";
const optionalText = z.string().optional();

export const playwrightEnvironment = defineEnvironment({
  shape: {
    BURSTCI_PLAYWRIGHT_PLAN: optionalText,
    BURSTCI_RECORDING_DIRECTORY: optionalText,
    BURSTCI_CURRENT_TESTS: optionalText,
    BURSTCI_REPOSITORY_ROOT: optionalText,
    NODE_OPTIONS: z.string().default(""),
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
  selectedTests: z.array(z.tuple([z.string(), z.string()])),
  skippedTests: z.array(z.string()),
  changedFiles: z.array(z.string()),
  recordCommitSha: z.string().optional(),
  recordingDirectory: z.string().optional(),
  recorderOptions: z.string().optional(),
  configDirectory: z.string(),
});

export type PlaywrightState = z.infer<typeof playwrightStateSchema>;

export const requiredState = ({
  text,
}: {
  text: string | undefined;
}): { state: PlaywrightState } => ({
  state: playwrightStateSchema.parse(JSON.parse(String(text))),
});

export const parseState = ({ text }: { text: string | undefined }): { state?: PlaywrightState } => {
  if (text === undefined) return {};
  return { state: parseJson({ text, schema: playwrightStateSchema }).value };
};
