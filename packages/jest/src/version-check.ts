import { createRequire } from "node:module";
import { guarded } from "@burstci/core";
import { z } from "zod";

const OLDEST_SUPPORTED_MAJOR = 27;
const JEST_CONFIG_BUILD = /[\\/]jest-config[\\/]build[\\/]/;

const jestPackageSchema = z.object({ version: z.string() });

const runningJestVersion = (): { version: string } => ({
  version: guarded({
    label: "reading the version of the running Jest",
    run: () => {
      const [configLoader] = Object.keys(require.cache).filter((file) =>
        JEST_CONFIG_BUILD.test(file),
      );
      return jestPackageSchema.parse(
        createRequire(z.string().parse(configLoader))("../package.json"),
      ).version;
    },
    fallback: `${OLDEST_SUPPORTED_MAJOR}.0.0`,
  }),
});

export const checkVersion = (): { supported: boolean } => {
  const { version } = runningJestVersion();
  const supported = Number.parseInt(version, 10) >= OLDEST_SUPPORTED_MAJOR;
  if (!supported)
    process.stdout.write(
      `burstci: this Jest version is not supported (${OLDEST_SUPPORTED_MAJOR} or later is needed), so every test runs and nothing is recorded\n`,
    );
  return { supported };
};
