# @burstci/bun

**Website: [burstci.com](https://burstci.com)**

English | [日本語](README.ja.md)

A `bun test` preload that runs only the tests affected by your change. See the [burstci README](../../README.md) for how it works.

## Install

```sh
bun add --dev @burstci/bun
```

bun 1.2.22 to 1.4 is supported.

## Setup

```ts
// burstci.ts
import burstci from "@burstci/bun";

const mode = process.env.TEST_MODE === "all" ? "all" : "select";

await burstci({ mode });
```

```toml
# bunfig.toml
[test]
preload = ["./burstci.ts"]
```

`mode` is required; see [Mode](../../README.md#mode) for what each value does.
This example runs every test when `TEST_MODE` is `all` and only the related ones otherwise; the variable name is up to you.

Keep running `bun test` as before.
On GitHub Actions, add [burstci/setup](https://github.com/burstci/setup) before the test step so the records are kept, and set `TEST_MODE` in the workflow as in [GitHub Actions](../../README.md#github-actions).

## Narrowing

bun shares module state between test files, so a test file is also counted as calling what earlier files called, and fewer tests are skipped.
Running `bun test --isolate` records the calls of each test file alone, which narrows the selection to the tests that called the changed functions. bun gives no hook after the last file in this mode, so the record is saved after every test file.

## Coverage

Keep `coverageThreshold` in `bunfig.toml` and run `bun test --coverage` as before; nothing else needs to be set.
When burstci runs only some of the tests, the threshold applies only to the files changed since the record, and every test that called a changed file runs so the whole file is measured.
The other files are loaded from a path under `.burstci/node_modules/`, which bun leaves out of the coverage report.
The files that did not change are compared with the record instead: burstci counts the functions that the tests run now and the skipped tests called in the record. When a deleted or edited test leaves a function uncalled and the file falls below the functions threshold, the run fails and lists the lines. Lines are measured by bun for changed files only. When only some tests run (file filters, `-t`, `--shard`, `--only`), this comparison is skipped and a note is printed.
When every test runs (the `all` mode, or when the dependencies cannot be traced), coverage covers the whole project.
Before bun 1.4, `bun test --coverage` always runs every test; runs without `--coverage` are still narrowed.

## Selection report

Each run writes why each test file ran or was skipped to `.burstci/last-selection.json`; see [Selection report](../../README.md#selection-report).
