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

## Function-level selection

When a file changed only inside function bodies, only the test files that called one of those functions run.
In `all` mode, the wrapper adds a call probe to each function of your source files before your transform runs, and keeps the source map pointing at your code.

Changes outside function bodies are compared statement by statement:

- Comments, formatting, and types select no tests, except a test that read the source text of a function (`toString()`). In a repository with a dependency that turns types into code, such as `typia`, a type change falls back to the whole file.
- A constant, class, or function that the file keeps to itself selects the test files that called a function using it.

The whole file counts instead, so every test file that loaded it runs, when:

- the change is to an import, an export, or a statement that runs code when the file loads, or in a file that is not JavaScript or TypeScript
- the test file started a child process or worker, or also read the file with `fs`
- something outside the test files also loaded the file, such as a custom `testEnvironment`, `globalSetup`, or the Jest config
- Node is older than 22.15
- `ts-jest` or `jest-preset-angular` transforms the file without `isolatedModules: true` in its options, because they check the types of the code they are given
- coverage is enabled, in the run that recorded or in the run that selects
- the recording run ran only some of the tests in each file (`-t`) or was interrupted
- the file was edited while the recording run was using it

## Known limitations

- Passing `--reporters` on the CLI removes the burstci reporter, so the record cannot be saved (selection still works).
- A custom `runner` that does not use the Jest runtime (one that runs each test file in its own child process, for example) cannot be recorded, so every test keeps running and burstci says so.

## Selection report

Each run writes why each test file ran or was skipped to `.burstci/last-selection.json`; see [Selection report](../../README.md#selection-report).
