# burstci

English | [日本語](README.ja.md)

Run only the tests affected by your change, without missing the ones that could break.

burstci records which files each test actually reads at runtime, and on a pull request runs only the tests that read a changed file.
It is a plugin for your test tool, not a CLI wrapper: add one line to your config and keep running your tests as before.

- **Runtime dependencies, not import graphs**: files read with `fs`, child processes, built packages in your workspace, and browser scripts are all tracked.
- **Function-level for code loaded through bun or Node's module loader**: when a change stays inside function bodies, only the tests that called those functions run.
- **Safe by default**: when burstci cannot trace the dependencies (no record, a test tool config change, a CI workflow change), every test runs.
- **Works with shallow clones and uncommitted changes**: changes are found by comparing blob hashes, not git diffs.

## Packages

Pick the package for your test tool and follow its setup guide.

| Test tool  | Package               | Supported versions | Setup                                                |
| ---------- | --------------------- | ------------------ | ---------------------------------------------------- |
| Vitest     | `@burstci/vitest`     | 3.1 to 5           | [packages/vitest](packages/vitest/README.md)         |
| Jest       | `@burstci/jest`       | 27 to 30           | [packages/jest](packages/jest/README.md)             |
| bun test   | `@burstci/bun`        | 1.2.22 to 1.4      | [packages/bun](packages/bun/README.md)               |
| Playwright | `@burstci/playwright` | 1.40 to 1.65       | [packages/playwright](packages/playwright/README.md) |

All packages need Node 22.12 or later.

## Mode

Every plugin takes a required `mode`:

- `"all"` runs every test and records what each one read.
- `"select"` runs only the tests affected by the change since the record.

burstci reads no environment variable to decide it, so write the rule in your config, for example:

```ts
burstci({ mode: process.env.XXX === "all" ? "all" : "select" });
```

The variable name is up to you; burstci does not read it.

A missing or unknown value runs every test and prints why.

## GitHub Actions

Add [burstci/setup](https://github.com/burstci/setup) before the step that runs your tests, so records are kept in the GitHub Actions cache.
Its `mode` output is `select` on pull requests and merge queues and `all` otherwise; pass it to your tests under a name your config reads.

```yaml
steps:
  - uses: actions/checkout@v7
  - id: burstci
    uses: burstci/setup@v1
  - run: npm test
    env:
      XXX: ${{ steps.burstci.outputs.mode }}
```

## How it works

1. **`all`** (for example on a push to main): every test runs, and burstci records the files each test file read, the paths it checked, and the directories it listed, together with the blob hash of every file in the commit.
2. **`select`** (for example on a pull request or your machine): burstci compares the recorded blob hashes with the current ones and runs the tests that read a changed file, plus new tests.
3. **Function-level selection**: with bun, and with Node 22.15 or later for files loaded through Node's own module loader, burstci adds a call probe to each function while recording and keeps a hash of each function body and of the code outside them. When a file changed only inside function bodies, a test that loaded the file runs only if it called one of those functions. A change outside function bodies, a test that started a child process or worker, or a file the test also read with `fs` falls back to the whole file. bun runs test files in one process, so a test also counts the calls made by the test files that ran before it.
4. **When `select` cannot trace the dependencies**: changes that are hard to judge (a test tool config, a CI workflow, a file only the main process reads, a lockfile other than pnpm's) and a missing record run every test. Records committed to git are ignored, so a pull request cannot bring its own record. A bun test that started a subprocess or worker always runs, because burstci cannot record inside it. The same goes for any test that starts a program other than Node (a native bundler, for example), except tools such as `cat` or `grep` that read only the files named in their arguments and the browser Playwright launches.
5. **Checking `select` on every `all` run**: before saving the new record, burstci works out which tests `select` would have picked from the previous record and checks that every failed test file is among them. The result and running totals (runs checked, runs with failures, missed test files) go to the log and the GitHub step summary, and a miss also shows a warning. Vitest 3.0 does not report failed tests to plugins, so the check is skipped there.

## Contributing

```sh
mise install && pnpm install
pnpm run ci                        # tsdown, tsc, biome, gitleaks
pnpm run build && pnpm exec vitest run test/integration/core   # record and select with the real test tool (one folder per tool)
pnpm run coverage                  # run the integration tests and require 100% coverage (needs Node 22.12.0 through mise or BURSTCI_OLDEST_NODE_BIN)
```

Each integration spec (`test/integration/<tool>/*.spec.ts`) creates a small repository under `/tmp`, installs each supported version of the test tool, and checks which tests burstci selected.
There are no unit tests. CI runs each integration test on one version of its tool and checks coverage; run them locally on the oldest and newest supported versions (the compat check) before a release.

## License

MIT
