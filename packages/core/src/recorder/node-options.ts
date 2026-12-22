import { fileURLToPath } from "node:url";

const preloadPath = fileURLToPath(new URL("./preload.cjs", import.meta.url));

export const withRecorder = ({
  nodeOptions,
}: {
  nodeOptions: string;
}): { nodeOptions: string } => ({
  nodeOptions: nodeOptions.includes(preloadPath)
    ? nodeOptions
    : `${nodeOptions} --require=${preloadPath}`.trim(),
});
