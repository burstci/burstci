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

## Limitations

- Passing `--reporter` on the CLI replaces the reporters from the config, so the record cannot be saved (selection still works).
- Browser scripts need sourcemaps; without them the source files are unknown and a warning is printed.
- Every page script that is loaded becomes a dependency, so a build that bundles everything into one file selects almost every test for a page change.
- Server reads are not split per test; a server change runs every test.

## Selection report

Each run writes why each test file ran or was skipped to `.burstci/last-selection.json`; see [Selection report](../../README.md#selection-report).
