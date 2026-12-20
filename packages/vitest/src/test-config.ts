import path from "node:path";
import type { Plan } from "@burstci/core";
import type { Vitest } from "vitest/node";
import { z } from "zod";
import { includesBurstci } from "./inline-projects";

const GLOB_SPECIAL_CHARACTERS = /[()[\]{}*?!+@]/g;

const escapeGlob = ({ pattern }: { pattern: string }): { escaped: string } => ({
  escaped: pattern.replace(GLOB_SPECIAL_CHARACTERS, "\\$&"),
});

const skippedPatterns = ({
  plan,
  directory,
}: {
  plan: Plan;
  directory: string;
}): { patterns: string[] } => ({
  patterns: plan.skippedTests
    .map((testFile) => path.relative(directory, path.join(plan.root, testFile)))
    .filter((relativePath) => !relativePath.startsWith(".."))
    .map((relativePath) => escapeGlob({ pattern: relativePath }).escaped),
});

export const testConfig = async ({
  plan,
  root,
  userTest,
}: {
  plan: Plan;
  root: string;
  userTest: { exclude?: string[]; dir?: string };
}) => {
  if (plan.runAll) return {};
  const { configDefaults } = await import("vitest/config");
  const { patterns } = skippedPatterns({
    plan,
    directory: path.resolve(root, userTest.dir ?? ""),
  });
  const changedFiles = plan.changedFiles.map(({ filePath }) => path.join(plan.root, filePath));
  return {
    test: {
      exclude: [...(userTest.exclude ?? configDefaults.exclude), ...patterns],
      passWithNoTests: true,
      coverage: { changed: plan.recordCommitSha },
      experimental: { vcsProvider: { findChangedFiles: async () => changedFiles } },
    },
  };
};

export const excludeSkippedTests = ({ plan, vitest }: { plan?: Plan; vitest: Vitest }) => {
  if (plan === undefined || plan.runAll) return;
  if (!includesBurstci({ plugins: vitest.vite.config.plugins })) return;
  vitest.projects
    .filter((project) => !includesBurstci({ plugins: project.vite.config.plugins }))
    .forEach((project) => {
      const { patterns } = skippedPatterns({
        plan,
        directory: project.config.dir ?? project.config.root,
      });
      Reflect.set(project.config, "exclude", [...project.config.exclude, ...patterns]);
    });
};

const excludeObjectSchema = z.object({
  test: z.object({
    exclude: z
      .looseObject({})
      .transform((exclude) => Object.values(exclude).filter((value) => typeof value === "string")),
  }),
});

export const normalizeExclude = ({ config }: { config: object }) => {
  const parsed = excludeObjectSchema.safeParse(config);
  if (parsed.success) Reflect.set(Reflect.get(config, "test"), "exclude", parsed.data.test.exclude);
};
