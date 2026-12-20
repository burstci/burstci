import type burstci from "./dist/index.js" with { "resolution-mode": "import" };

declare const plugin: typeof burstci & { default: typeof burstci };
export = plugin;
