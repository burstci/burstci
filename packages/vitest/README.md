# @burstci/vitest

**Website: [burstci.com](https://burstci.com)**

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

const mode = process.env.TEST_MODE === "all" ? "all" : "select";

export default defineConfig({
  plugins: [burstci({ mode })],
});
```

`mode` is required; see [Mode](../../README.md#mode) for what each value does.
This example runs every test when `TEST_MODE` is `all` and only the related ones otherwise; the variable name is up to you.
Keep running `vitest run` as before.
A CommonJS config such as `vitest.config.cjs` can load it with `const burstci = require("@burstci/vitest")`.
With `test.projects`, the plugin in the root config also covers the inline projects.
Projects that are only config files are recorded and narrowed through a reporter the plugin adds next to Vitest's own, so passing `--reporter` on the CLI with such projects saves no record and runs every test in those projects; set `reporters` in the config instead.
On GitHub Actions, add [burstci/setup](https://github.com/burstci/setup) before the test step so the records are kept, and set `TEST_MODE` in the workflow as in [GitHub Actions](../../README.md#github-actions).

## Switching the mode from scripts

Vitest's own `--mode` can choose it instead of an environment variable:

```ts
export default defineConfig(({ mode }) => ({
  plugins: [burstci({ mode: mode === "all" ? "all" : "select" })],
}));
```

Then `vitest run --mode all` runs every test and `vitest run` runs only the related ones.

## Function-level selection

When a file changed only inside function bodies, only the test files that called one of those functions run.
In `all` mode, the plugin adds a call probe to each function of your source files as Vitest transforms them, with a source map so errors keep pointing at your code.

Changes outside function bodies are compared statement by statement:

- Comments, formatting, and types select no tests, except a test that read the source text of a function (`toString()`). In a repository with a dependency that turns types into code, such as `typia`, a type change falls back to the whole file.
- A constant, class, or function that the file keeps to itself selects the test files that called a function using it.

The whole file counts instead, so every test file that loaded it runs, when:

- the change is to an import, an export, or a statement that runs code when the file loads, or in a file that is not JavaScript or TypeScript, such as a `.vue` file
- the test file started a child process or worker, or also read the file with `fs` or `?raw`
- coverage is enabled, in the run that recorded or in the run that selects
- the recording run ran only some of the tests in each file (`-t`, tags, or `file:line`) or stopped early
- the file was edited while the recording run was using it
- the project is only a config file (`projects: ["packages/*"]`) and does not use the plugin itself

## Coverage

When burstci runs only some of the tests, a coverage threshold over the whole project would fail on the files those tests do not reach.
So in a narrowed run, the plugin checks coverage only for the files changed since the record, and runs every test that loaded a changed file so the whole file is measured.
When every test runs (the `all` mode, or when the selection is in doubt), coverage covers the whole project as configured.
Nothing needs to be set for this: keep `coverage` in your config and run `vitest run --coverage`.

With Vitest 3, the changed files come from git, so the recorded commit must be in the checkout (`fetch-depth: 0` on GitHub Actions).

If another tool such as `bun test` runs the tests and records them, and Vitest only measures coverage, use `burstci({ record: false })` so Vitest reads that record without writing its own.

## Known limitations

- The `vmThreads` and `vmForks` pools cannot be recorded (every test runs instead).
- Test files in browser mode cannot be recorded, so they run every time. burstci counts them after recording.

## Selection report

Each run writes why each test file ran or was skipped to `.burstci/last-selection.json`; see [Selection report](../../README.md#selection-report).
