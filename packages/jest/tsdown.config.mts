import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/environment.ts", "src/reporter.ts", "src/transformer.ts"],
  unbundle: true,
  format: "cjs",
  dts: true,
  fixedExtension: false,
  sourcemap: true,
});
