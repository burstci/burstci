import fs from "node:fs";
import path from "node:path";
import { parseJson } from "@burstci/core";
import { z } from "zod";
import { SERVER_MARK } from "./playwright-state";

const lineSchema = z.looseObject({
  tests: z.array(z.string()),
  dependencies: z.array(z.string()),
});

const parseLine = ({ text }: { text: string }) => ({
  line: parseJson({ text, schema: lineSchema }).value,
});

export const rewriteRecording = ({
  directory,
  allTestFiles,
  extraTargets,
}: {
  directory: string;
  allTestFiles: string[];
  extraTargets: Map<string, string[]>;
}): { serverReads: Set<string> } => {
  const files = fs
    .readdirSync(directory)
    .filter((fileName) => fileName.endsWith(".jsonl"))
    .map((fileName) => path.join(directory, fileName));
  const rewritten = files.map((filePath) => {
    const lines = fs
      .readFileSync(filePath, "utf8")
      .split("\n")
      .map((text) => {
        const { line } = parseLine({ text });
        if (!line) return { text, serverReads: [] };
        const isServer = line.tests.includes(SERVER_MARK);
        const tests = isServer ? allTestFiles : line.tests;
        const added = tests.flatMap((test) => extraTargets.get(test) ?? []);
        const serverReads = isServer
          ? line.dependencies.flatMap((entry) =>
              entry.startsWith("read:") ? [entry.slice(5)] : [],
            )
          : [];
        if (!isServer && added.length === 0) return { text, serverReads };
        return {
          text: JSON.stringify({ ...line, tests: [...new Set([...tests, ...added])] }),
          serverReads,
        };
      });
    fs.writeFileSync(filePath, lines.map(({ text }) => text).join("\n"));
    return lines.flatMap(({ serverReads }) => serverReads);
  });
  return { serverReads: new Set(rewritten.flat()) };
};
