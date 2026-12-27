import fs from "node:fs";
import path from "node:path";
import { attempt, guarded, installProbes } from "@burstci/core";
import { playwrightEnvironment } from "./playwright-state";

const followMainProcess = ({ directory }: { directory: string }) => {
  const seen = new Set<string>();
  const outputFile = path.join(directory, `main-${process.pid}.jsonl`);
  installProbes({
    recordCall: ({ filePath, index }) => {
      const key = `${index} ${filePath}`;
      if (seen.has(key)) return;
      seen.add(key);
      const line = { tests: [], dependencies: [], calls: { [filePath]: [index] } };
      attempt({ run: () => fs.appendFileSync(outputFile, `${JSON.stringify(line)}\n`) });
    },
    recordLoadedSource: () => undefined,
  });
};

const writePlugin = ({ directory }: { directory: string }) => {
  const plugin = path.join(directory, "probe-plugin.cjs");
  fs.writeFileSync(
    plugin,
    `module.exports = require(${JSON.stringify(path.join(__dirname, "probe-plugin.js"))});\n`,
  );
  require(plugin);
  return { plugin };
};

export const startProbes = ({
  directory,
  root,
}: {
  directory: string;
  root: string;
}): { variables: { PW_TEST_SOURCE_TRANSFORM?: string; PW_TEST_SOURCE_TRANSFORM_SCOPE?: string } } =>
  guarded({
    label: "preparing call probes (test helpers count as whole files)",
    run: () => {
      if (playwrightEnvironment.read().values.PW_TEST_SOURCE_TRANSFORM) return { variables: {} };
      followMainProcess({ directory });
      const { plugin } = writePlugin({ directory });
      return {
        variables: { PW_TEST_SOURCE_TRANSFORM: plugin, PW_TEST_SOURCE_TRANSFORM_SCOPE: root },
      };
    },
    fallback: { variables: {} },
  });
