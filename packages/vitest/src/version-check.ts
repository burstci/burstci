import * as vitestNode from "vitest/node";

export const checkVersion = (): { supported: boolean } => {
  const supported = Number.parseFloat(String(vitestNode.version)) >= 3.1;
  if (!supported)
    process.stdout.write(
      "burstci: this Vitest version is not supported (3.1.0 or later is needed), so every test runs and nothing is recorded\n",
    );
  return { supported };
};
