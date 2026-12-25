# @burstci/jest

**Website: [burstci.com](https://burstci.com)**

English | [日本語](README.ja.md)

A Jest config wrapper that runs only the tests affected by your change. See the [burstci README](../../README.md) for how it works.

## Install

```sh
npm install --save-dev @burstci/jest
```

Jest 27 to 30 and Node 22.12 or later are supported. On an older Jest, burstci says so and every test runs without recording.

## Setup

```js
// jest.config.js
const mode = process.env.TEST_MODE === "all" ? "all" : "select";

module.exports = require("@burstci/jest")(
  {
    // your config
  },
  { mode },
);
```

`mode` is required; see [Mode](../../README.md#mode) for what each value does.
This example runs every test when `TEST_MODE` is `all` and only the related ones otherwise; the variable name is up to you.

A function that returns your config also works: `require("@burstci/jest")(async () => ({ ... }), { mode })`.
Keep running `jest` as before.
With `projects`, the wrapper also covers the projects written inline, and on Jest 29.3 or later the projects written as paths or globs (such as `"<rootDir>/packages/*"`).
Files a custom `transform` reads while transforming a file (and files read by processes it starts) are recorded for every test that loads the transformed file, even when Jest reuses the transformed code from memory.
While recording, Jest does not reuse transformed code cached by an earlier run, so these transforms run again.
On GitHub Actions, add [burstci/setup](https://github.com/burstci/setup) before the test step so the records are kept, and set `TEST_MODE` in the workflow as in [GitHub Actions](../../README.md#github-actions).

## Known limitations

- Passing `--reporters` on the CLI removes the burstci reporter, so the record cannot be saved (selection still works).
- A custom `runner` that does not use the Jest runtime (one that runs each test file in its own child process, for example) cannot be recorded, so every test keeps running and burstci says so.

## Selection report

Each run writes why each test file ran or was skipped to `.burstci/last-selection.json`; see [Selection report](../../README.md#selection-report).
