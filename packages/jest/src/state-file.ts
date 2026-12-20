import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { guarded, parseJson, removeDirectory } from "@burstci/core";
import { type JestState, jestEnvironment, jestStateSchema } from "./shared-state";

export const readJestState = (): { state: JestState | undefined } => {
  const file = jestEnvironment.read().values.BURSTCI_JEST_STATE_FILE;
  const text = guarded({
    label: "reading the burstci state of this Jest run",
    run: () => (file === "" ? "" : fs.readFileSync(file, "utf8")),
    fallback: "",
  });
  return { state: parseJson({ text, schema: jestStateSchema }).value };
};

export const writeJestState = ({ state }: { state: JestState }): { file: string } =>
  guarded({
    label: "saving the burstci state of this Jest run",
    run: () => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), "burstci-jest-"));
      const file = path.join(directory, "state.json");
      fs.writeFileSync(file, JSON.stringify(state));
      process.once("exit", () =>
        removeDirectory({ directory, label: "removing the burstci state of this Jest run" }),
      );
      jestEnvironment.write({ values: { BURSTCI_JEST_STATE_FILE: file } });
      return { file };
    },
    fallback: { file: "" },
  });
