import module from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { appendRecording } from "./recording-file";

const OUTSIDE_TESTS = "loaded outside the tests";

export const followsOutsideLoads = typeof module.registerHooks === "function";

export const followOutsideLoads = () => {
  if (!followsOutsideLoads) return;
  const seen = new Set<string>();
  const record = ({ url }: { url: string }) => {
    if (!url.startsWith("file:") || url.includes("/node_modules/") || seen.has(url)) return;
    seen.add(url);
    appendRecording({
      line: {
        tests: [],
        dependencies: [],
        sourceHashes: { [fileURLToPath(url)]: OUTSIDE_TESTS },
      },
    });
  };
  Object.keys(require.cache).forEach((filePath) => {
    record({ url: pathToFileURL(filePath).href });
  });
  module.registerHooks({
    resolve: (specifier, context, nextResolve) => {
      const resolved = nextResolve(specifier, context);
      record(resolved);
      return resolved;
    },
  });
};
