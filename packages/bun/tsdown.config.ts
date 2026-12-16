import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/preload.ts", "src/test-api.ts"],
  unbundle: true,
  format: "esm",
  dts: true,
  fixedExtension: false,
  deps: { neverBundle: [/^bun:/] },
});
