# @burstci/vitest

English | [日本語](README.ja.md)

A Vitest plugin that runs only the tests affected by your change. See the [burstci README](../../README.md) for how it works.

## Install

```sh
npm install --save-dev @burstci/vitest
```

Vitest 3.1 to 5 and Node 22.12 or later are supported.

## Setup

```ts
// vitest.config.ts
import burstci from "@burstci/vitest";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [burstci()],
});
```

Keep running `vitest run` as before.
On GitHub Actions, add [burstci/setup](https://github.com/burstci/setup) before the test step so the records are kept.

## Mode

`burstci({ mode: "select" })` or `burstci({ mode: "all" })` fixes the mode in the config instead of deciding it from the environment.
`BURSTCI_MODE` (set by burstci/setup on CI) still wins over the config.
To switch between the two from scripts, read Vitest's own `--mode`:

```ts
export default defineConfig(({ mode }) => ({
  plugins: [burstci({ mode: mode === "all" ? "all" : "select" })],
}));
```

Then `vitest run --mode all` runs every test and `vitest run` runs only the related ones.

## Coverage

When burstci runs only some of the tests, a coverage threshold over the whole project would fail on the files those tests do not reach.
So in a narrowed run, the plugin checks coverage only for the files changed since the record, and runs every test that reached a changed file so the whole file is measured.
When every test runs (the `all` mode, or when the selection is in doubt), coverage covers the whole project as configured.
Nothing needs to be set for this: keep `coverage` in your config and run `vitest run --coverage`.

With Vitest 3, the changed files come from git, so the recorded commit must be in the checkout (`fetch-depth: 0` on GitHub Actions).

If another tool such as `bun test` runs the tests and records them, and Vitest only measures coverage, use `burstci({ record: false })` so Vitest reads that record without writing its own.

## Known limitations

- The `vmThreads` and `vmForks` pools cannot be recorded (every test runs instead).
