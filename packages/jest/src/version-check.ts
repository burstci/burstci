import { createRequire } from "node:module";
import path from "node:path";
import { guarded } from "@burstci/core";
import { z } from "zod";

const OLDEST_SUPPORTED_MAJOR = 27;
const JEST_CORE_BUILD = `${path.sep}@jest${path.sep}core${path.sep}build${path.sep}`;

export const packageSchema = z.looseObject({ version: z.string() });

export const foundJestCore = (): { coreFile: string | undefined } => ({
  coreFile: Object.keys(require.cache).find((file) => file.includes(JEST_CORE_BUILD)),
});

export const loadedJestCore = (): { coreFile: string } => ({
  coreFile: z.string().parse(foundJestCore().coreFile),
});

export const checkVersion = (): { supported: boolean } => {
  const major = guarded({
    label: "reading the version of the running Jest",
    run: () =>
      Number.parseInt(
        packageSchema.parse(createRequire(loadedJestCore().coreFile)("../package.json")).version,
        10,
      ),
    fallback: OLDEST_SUPPORTED_MAJOR,
  });
  const supported = major >= OLDEST_SUPPORTED_MAJOR;
  if (!supported)
    process.stdout.write(
      `burstci: this Jest version is not supported (${OLDEST_SUPPORTED_MAJOR} or later is needed), so every test runs and nothing is recorded\n`,
    );
  return { supported };
};
