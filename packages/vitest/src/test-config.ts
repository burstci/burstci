import path from "node:path";
import type { Plan } from "@burstci/core";
import type { Vitest } from "vitest/node";
import { z } from "zod";

const GLOB_SPECIAL_CHARACTERS = /[()[\]{}*?!+@]/g;

const escapeGlob = ({ pattern }: { pattern: string }): { escaped: string } => ({
  escaped: pattern.replace(GLOB_SPECIAL_CHARACTERS, "\\$&"),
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
  const testDirectory = path.resolve(root, userTest.dir ?? "");
  const skipped = plan.skippedTests.map(
    (testFile) =>
      escapeGlob({ pattern: path.relative(testDirectory, path.join(plan.root, testFile)) }).escaped,
  );
  const changedFiles = plan.changedFiles.map((filePath) => path.join(plan.root, filePath));
  return {
    test: {
      exclude: [...(userTest.exclude ?? configDefaults.exclude), ...skipped],
      passWithNoTests: true,
      coverage: { changed: plan.recordCommitSha },
      experimental: { vcsProvider: { findChangedFiles: async () => changedFiles } },
    },
  };
};

export const excludeSkippedTests = ({ plan, vitest }: { plan?: Plan; vitest: Vitest }) => {
  if (plan === undefined || plan.runAll) return;
  vitest.projects.forEach((project) => {
    const projectDirectory = project.config.dir ?? project.config.root;
    const patterns = plan.skippedTests
      .map((testFile) => path.relative(projectDirectory, path.join(plan.root, testFile)))
      .filter((relativePath) => !relativePath.startsWith(".."))
      .map((relativePath) => escapeGlob({ pattern: relativePath }).escaped);
    project.config.exclude.push(...patterns);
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
