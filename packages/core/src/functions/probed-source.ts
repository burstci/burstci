import MagicString, { type SourceMap } from "magic-string";
import { instrumentSource } from "./function-map";

const SOURCE_PATTERN = /^(?!.*\/node_modules\/)\/[^?\0]*\.[cm]?[jt]sx?$/;
const TEST_FILE_PATTERN = /[._](test|spec)\.[cm]?[jt]sx?$/;

export const takesProbes = ({ filePath }: { filePath: string }): boolean =>
  SOURCE_PATTERN.test(filePath) && !TEST_FILE_PATTERN.test(filePath);

export const probedSource = ({
  filePath,
  source,
}: {
  filePath: string;
  source: string;
}): { code: string; map: SourceMap } => {
  const { insertions } = instrumentSource({ filePath, source, withLoadProbe: true });
  const probed = insertions.reduce(
    (text, { offset, text: probe }) => text.appendLeft(offset, probe),
    new MagicString(source),
  );
  return {
    code: probed.toString(),
    map: probed.generateMap({ source: filePath, hires: "boundary" }),
  };
};
