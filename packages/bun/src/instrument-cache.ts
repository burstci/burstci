import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { type FunctionMap, guarded, instrumentSource, parseJson } from "@burstci/core";
import { z } from "zod";

const instrumentedSchema = z.object({
  code: z.string(),
  functionMap: z.object({ moduleHash: z.string(), functionHashes: z.array(z.string()) }),
});

export const createInstrumentCache = ({ runDirectory }: { runDirectory: string }) => {
  const directory = path.join(runDirectory, "instrumented");
  const instrument = ({
    file,
    source,
  }: {
    file: string;
    source: string;
  }): { code: string; functionMap: FunctionMap } => {
    const key = createHash("sha1").update(`${file}\0${source}`).digest("hex");
    const cacheFile = path.join(directory, `${key}.json`);
    const cached = fs.existsSync(cacheFile)
      ? parseJson({ text: fs.readFileSync(cacheFile, "utf8"), schema: instrumentedSchema }).value
      : undefined;
    if (cached) return cached;
    const instrumented = instrumentSource({ filePath: file, source });
    guarded({
      label: `caching the instrumented ${file}`,
      run: () => {
        fs.mkdirSync(directory, { recursive: true });
        fs.writeFileSync(cacheFile, JSON.stringify(instrumented));
      },
      fallback: undefined,
    });
    return instrumented;
  };
  return { instrument };
};
