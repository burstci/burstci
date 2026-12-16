import { defineConfig } from "vitest/config";

const TEN_MINUTES_IN_MILLISECONDS = 10 * 60 * 1000;

export default defineConfig({
  test: {
    include: ["test/integration/**/*.spec.ts"],
    fileParallelism: false,
    testTimeout: TEN_MINUTES_IN_MILLISECONDS,
    hookTimeout: TEN_MINUTES_IN_MILLISECONDS,
    setupFiles: ["test/helpers/point-coverage.ts"],
    coverage: {
      provider: "v8",
      autoAttachSubprocess: true,
      include: ["packages/*/src/**/*.ts", "packages/*/dist/**/*.js"],
      exclude: ["packages/core/src/index.ts", "packages/*/dist/_virtual/**", "packages/bun/**"],
      excludeAfterRemap: true,
      thresholds: {
        lines: 100,
        branches: 100,
        functions: 100,
        statements: 100,
      },
    },
  },
});
