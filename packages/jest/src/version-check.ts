import { createRequire } from "node:module";
import path from "node:path";
import { guarded } from "@burstci/core";
import { z } from "zod";

const OLDEST_SUPPORTED_MAJOR = 27;

const jestPackageSchema = z.object({ version: z.string() });

export const checkVersion = ({ directory }: { directory: string }): { supported: boolean } => {
  const version = guarded({
    label: "reading the Jest version",
    run: () =>
      jestPackageSchema.parse(
        createRequire(path.join(directory, "package.json"))("jest/package.json"),
      ).version,
    fallback: "",
  });
  const supported = !(Number.parseInt(version, 10) < OLDEST_SUPPORTED_MAJOR);
  if (!supported)
    process.stdout.write(
      `burstci: this Jest version is not supported (${OLDEST_SUPPORTED_MAJOR} or later is needed), so every test runs and nothing is recorded\n`,
    );
  return { supported };
};
