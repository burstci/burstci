import fs from "node:fs";
import { guarded, probedSource, takesProbes } from "@burstci/core";

const readSource = ({ filePath }: { filePath: string }) => ({
  source: fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : undefined,
});

export const withFunctionProbes = ({ code, id }: { code: string; id: string }) =>
  takesProbes({ filePath: id })
    ? guarded({
        label: `adding call probes to ${id}`,
        run: () =>
          readSource({ filePath: id }).source === code
            ? probedSource({ filePath: id, source: code })
            : undefined,
        fallback: undefined,
      })
    : undefined;
