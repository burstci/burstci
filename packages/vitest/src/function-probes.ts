import fs from "node:fs";
import { guarded, instrumentSource } from "@burstci/core";
import MagicString from "magic-string";

const SOURCE_PATTERN = /^(?!.*\/node_modules\/)\/[^?\0]*\.[cm]?[jt]sx?$/;
const TEST_FILE_PATTERN = /[._](test|spec)\.[cm]?[jt]sx?$/;

const readSource = ({ filePath }: { filePath: string }) => ({
  source: fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : undefined,
});

export const withFunctionProbes = ({ code, id }: { code: string; id: string }) => {
  if (!SOURCE_PATTERN.test(id) || TEST_FILE_PATTERN.test(id)) return undefined;
  return guarded({
    label: `adding call probes to ${id}`,
    run: () => {
      if (readSource({ filePath: id }).source !== code) return undefined;
      const { insertions } = instrumentSource({ filePath: id, source: code, withLoadProbe: true });
      const instrumented = insertions.reduce(
        (text, insertion) => text.appendLeft(insertion.offset, insertion.text),
        new MagicString(code),
      );
      return {
        code: instrumented.toString(),
        map: instrumented.generateMap({ source: id, hires: "boundary" }),
      };
    },
    fallback: undefined,
  });
};
