# @burstci/bun

English | [日本語](README.ja.md)

A `bun test` preload that runs only the tests affected by your change. See the [burstci README](../../README.md) for how it works.

## Install

```sh
bun add --dev @burstci/bun
```

bun 1.2.22 to 1.4 is supported.

## Setup

```toml
# bunfig.toml
[test]
preload = ["@burstci/bun"]
```

Keep running `bun test` as before.
On GitHub Actions, add [burstci/setup](https://github.com/burstci/setup-dev) before the test step so the records are kept.

## Narrowing

bun shares module state between test files, so a test file is also counted as calling what earlier files called, and fewer tests are skipped.
Running `bun test --isolate` records the calls of each test file alone, which narrows the selection to the tests that called the changed functions.

## Coverage

A `coverageThreshold` in `bunfig.toml` fails when burstci runs only some of the tests.
Check the whole coverage only in runs where every test runs (for example `bun test --coverage` on main), or measure coverage with Vitest and [`burstci({ record: false })`](../vitest/README.md#coverage), which checks only the changed files.
