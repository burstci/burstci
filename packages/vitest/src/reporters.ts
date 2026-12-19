import { coreEnvironment } from "@burstci/core";
import type { ViteUserConfig } from "vitest/config";
import type { Vitest } from "vitest/node";

type UserReporters = NonNullable<ViteUserConfig["test"]>["reporters"];

const vitestDefaultReporters = async (): Promise<{ reporters: string[] }> => {
  const { configDefaults } = await import("vitest/config");
  if (configDefaults.reporters.length > 0) return { reporters: configDefaults.reporters };
  const onGithubActions = coreEnvironment.read().values.GITHUB_ACTIONS === "true";
  return { reporters: ["default", ...(onGithubActions ? ["github-actions"] : [])] };
};

export const reportersWithInit = async ({
  userReporters,
  onInit,
}: {
  userReporters: UserReporters;
  onInit: (vitest: Vitest) => void;
}) => {
  const { reporters } =
    [userReporters ?? []].flat().length === 0 ? await vitestDefaultReporters() : { reporters: [] };
  return { reporters: [...reporters, { onInit }] };
};

export const reporterOnCommandLine = (): { given: boolean } => ({
  given: process.argv.some(
    (argument) => argument === "--reporter" || argument.startsWith("--reporter="),
  ),
});
