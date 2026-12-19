import path from "node:path";
import type { Plan } from "@burstci/core";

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
  const changedFiles = plan.changedFiles.map(({ filePath }) => path.join(plan.root, filePath));
  return {
    test: {
      exclude: [...(userTest.exclude ?? configDefaults.exclude), ...skipped],
      passWithNoTests: true,
      coverage: { changed: plan.recordCommitSha },
      experimental: { vcsProvider: { findChangedFiles: async () => changedFiles } },
    },
  };
};
