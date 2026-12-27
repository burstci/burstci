import MagicString, { type SourceMap } from "magic-string";
import { TEST_FILE_PATTERN } from "../select/rules";
import { textHash } from "../text-hash";
import { parsedFunctions } from "./function-map";
import { loadInsertionsOf } from "./probes";

const SOURCE_PATTERN = /^(?!.*\/node_modules\/)\/[^?\0]*\.[cm]?[jt]sx?$/;

export const takesProbes = ({ filePath }: { filePath: string }): boolean =>
  SOURCE_PATTERN.test(filePath) && !TEST_FILE_PATTERN.test(filePath);

export const probedSource = ({
  filePath,
  source,
}: {
  filePath: string;
  source: string;
}): { code: string; map: SourceMap } => {
  const { program, insertions } = parsedFunctions({ filePath, source });
  const { hash: sourceHash } = textHash({ text: source });
  const probed = [...insertions, ...loadInsertionsOf({ filePath, sourceHash, program })].reduce(
    (text, { offset, text: probe }) => text.appendLeft(offset, probe),
    new MagicString(source),
  );
  return {
    code: probed.toString(),
    map: probed.generateMap({ source: filePath, hires: "boundary" }),
  };
};
