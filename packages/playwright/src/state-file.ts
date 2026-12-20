import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { guarded, parseJson } from "@burstci/core";
import {
  type PlaywrightState,
  playwrightEnvironment,
  playwrightStateSchema,
} from "./playwright-state";

const stateText = (): { text: string | undefined } => {
  const file = playwrightEnvironment.read().values.BURSTCI_PLAYWRIGHT_STATE_FILE;
  if (file === undefined) return { text: undefined };
  return {
    text: guarded({
      label: "reading the burstci state of this Playwright run",
      run: () => fs.readFileSync(file, "utf8"),
      fallback: undefined,
    }),
  };
};

export const savedState = (): { state?: PlaywrightState } => {
  const { text } = stateText();
  if (text === undefined) return {};
  return { state: parseJson({ text, schema: playwrightStateSchema }).value };
};

export const requiredSavedState = (): { state: PlaywrightState } => ({
  state: playwrightStateSchema.parse(JSON.parse(String(stateText().text))),
});

export const saveState = ({ state }: { state: PlaywrightState }) =>
  guarded({
    label: "saving the burstci state of this Playwright run",
    run: () => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), "burstci-playwright-"));
      const file = path.join(directory, "state.json");
      fs.writeFileSync(file, JSON.stringify(state));
      process.once("exit", () =>
        guarded({
          label: "removing the burstci state of this Playwright run",
          run: () => fs.rmSync(directory, { recursive: true, force: true }),
          fallback: undefined,
        }),
      );
      playwrightEnvironment.write({ values: { BURSTCI_PLAYWRIGHT_STATE_FILE: file } });
    },
    fallback: undefined,
  });
