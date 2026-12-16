import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/index.ts", "src/worker-hook.ts"],
  unbundle: true,
  format: "esm",
  dts: true,
  fixedExtension: false,
  sourcemap: true,
});
