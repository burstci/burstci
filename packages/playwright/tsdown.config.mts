import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/reporter.ts", "src/worker-hook.ts", "src/probe-plugin.ts"],
  unbundle: true,
  format: "cjs",
  dts: true,
  fixedExtension: false,
  sourcemap: true,
});
