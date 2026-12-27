import module from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { appendRecording } from "./recording-file";

const OUTSIDE_TESTS = "loaded outside the tests";

export const followsOutsideLoads = typeof module.registerHooks === "function";

const installation = { installed: false };

const seen = new Set<string>();

export const followOutsideLoads = () => {
  if (!followsOutsideLoads) return;
  seen.clear();
  const record = ({ url }: { url: string }) => {
    if (!url.startsWith("file:") || url.includes("/node_modules/") || seen.has(url)) return;
    seen.add(url);
    appendRecording({
      name: "outside",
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
  if (installation.installed) return;
  installation.installed = true;
  module.registerHooks({
    resolve: (specifier, context, nextResolve) => {
      const resolved = nextResolve(specifier, context);
      record(resolved);
      return resolved;
    },
  });
};
