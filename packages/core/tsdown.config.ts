import { defineConfig } from "tsdown";

export default defineConfig([
  {
    entry: ["src/index.ts", "src/recorder/index.ts", "src/recorder/handle.ts"],
    unbundle: true,
    format: "esm",
    dts: true,
    fixedExtension: false,
    sourcemap: true,
  },
  {
    entry: ["src/recorder/preload.cts"],
    outDir: "dist/recorder",
    format: "cjs",
    clean: false,
    sourcemap: true,
  },
]);
