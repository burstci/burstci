# @burstci/playwright

**Website: [burstci.com](https://burstci.com)**

English | [日本語](README.ja.md)

A Playwright config wrapper that runs only the test files affected by your change. See the [burstci README](../../README.md) for how it works.

## Install

```sh
npm install --save-dev @burstci/playwright
```

Playwright 1.40 to 1.65 and Node 22.12 or later are supported.
Supported targets are Chromium and a Node server started by `webServer`.

## Setup

```js
// playwright.config.js
const { defineConfig } = require("@playwright/test");
const burstci = require("@burstci/playwright");

const mode = process.env.TEST_MODE === "all" ? "all" : "select";

module.exports = burstci(
  defineConfig({
    // your config
  }),
  { mode },
);
```

`mode` is required; see [Mode](../../README.md#mode) for what each value does.
This example runs every test when `TEST_MODE` is `all` and only the related ones otherwise; the variable name is up to you.

Keep running `playwright test` as before.
On GitHub Actions, add [burstci/setup](https://github.com/burstci/setup) before the test step so the records are kept, and set `TEST_MODE` in the workflow as in [GitHub Actions](../../README.md#github-actions).

## What is recorded

| Where it is read                        | How it is recorded                                                                                                                        |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Workers (test files, helpers, fixtures) | The core recorder, told the current test file at the start of each test                                                                   |
| The browser (page scripts)              | Scripts and sourcemaps from the CDP `Debugger.scriptParsed` event; every file in the sourcemap `sources` becomes a dependency of the test |
| `webServer` (the server)                | The core recorder; the server is shared by all tests, so its reads are attached to every test                                             |
| Setup projects (`dependencies`)         | Dependencies of setup tests are also attached to every test of the projects that depend on them                                           |
| Tracked files nobody read               | Files only the build reads (styles, build configs) run every test when they change (Markdown, docs, and other tools' tests excluded)      |

When selecting, skipped test files are added to each project's `grepInvert` (setup projects are never narrowed).
When nothing is selected, the "No tests found" failure is turned into a pass.

## Function-level selection

Test helpers such as page objects are followed by function: when a helper file changed only inside function bodies, only the test files that called one of those functions run.
In `all` mode, burstci adds a call probe to each function through the Babel plugin hook of Playwright (`PW_TEST_SOURCE_TRANSFORM`), so errors keep pointing at your code.

- Outside function bodies, changes to comments, formatting, and types select no tests, and a constant, class, or function that the file keeps to itself selects the test files that called a function using it.
- A worker runs several test files in one process, so a test also counts the calls made by the test files that ran before it in the same worker.
- The whole file counts when the change is to an import, an export, or a statement that runs code when the file loads, when the test also read the file with `fs` or started a child process, or when you set `PW_TEST_SOURCE_TRANSFORM` yourself.
- A function called outside tests, such as in the global setup or in the teardown of a worker fixture, counts as called by every test.
- Files that the config loads count as whole files. So do the records of a run of only some tests in a file (`--grep`, `test.only`, `--shard`, a run that stopped early, or a `grep` in the config).
- On Playwright versions that load ES modules in a separate thread, helpers written as ES modules count as whole files.
- Page scripts and the server are followed by file, not by function.

## Limitations

- Passing `--reporter` on the CLI replaces the reporters from the config, so the record cannot be saved (selection still works).
- Browser scripts need sourcemaps; without them the source files are unknown and a warning is printed.
- Every page script that is loaded becomes a dependency, so a build that bundles everything into one file selects almost every test for a page change.
- Server reads are not split per test; a server change runs every test.

## Selection report

Each run writes why each test file ran or was skipped to `.burstci/last-selection.json`; see [Selection report](../../README.md#selection-report).
