import MagicString, { type SourceMap } from "magic-string";
import { TEST_FILE_PATTERN } from "../select/rules";
import { textHash } from "../text-hash";
import { callInsertions, parsedFunctions } from "./function-map";
import { callProbeOf, loadInsertionsOf, loadProbeOf } from "./probes";

const SOURCE_PATTERN = /^(?!.*\/node_modules\/)\/[^?\0]*\.[cm]?[jt]sx?$/;

export const takesProbes = ({ filePath }: { filePath: string }): boolean =>
  SOURCE_PATTERN.test(filePath) && !TEST_FILE_PATTERN.test(filePath);

export const functionProbes = ({ filePath, source }: { filePath: string; source: string }) => {
  const { program, functions } = parsedFunctions({ filePath, source });
  const { hash: sourceHash } = textHash({ text: source });
  return {
    calls: functions.map(({ node }, index) => ({
      bodyStart: node.body.start,
      probe: callProbeOf({ filePath, index }),
    })),
    loads: loadInsertionsOf({ filePath, sourceHash, program }).map(() =>
      loadProbeOf({ filePath, sourceHash }),
    ),
  };
};

export const probedSource = ({
  filePath,
  source,
}: {
  filePath: string;
  source: string;
}): { code: string; map: SourceMap } => {
  const { program, functions } = parsedFunctions({ filePath, source });
  const { hash: sourceHash } = textHash({ text: source });
  const probed = [
    ...callInsertions({ filePath, functions }),
    ...loadInsertionsOf({ filePath, sourceHash, program }),
  ].reduce(
    (text, { offset, text: probe }) => text.appendLeft(offset, probe),
    new MagicString(source),
  );
  return {
    code: probed.toString(),
    map: probed.generateMap({ source: filePath, hires: "boundary" }),
  };
};
