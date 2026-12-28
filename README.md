# burstci

**Website: [burstci.com](https://burstci.com)**

English | [日本語](README.ja.md)

Run only the tests affected by your change, without missing the ones that could break.

burstci records which files each test actually reads at runtime, and on a pull request runs only the tests that read a changed file.
It is a plugin for your test tool, not a CLI wrapper: add one line to your config and keep running your tests as before.

- **Runtime dependencies, not import graphs**: files read with `fs`, child processes, built packages in your workspace, and browser scripts are all tracked.
- **Function-level for code loaded through Vitest, Jest, Playwright's workers, bun, or Node's module loader**: when a change stays inside function bodies, only the tests that called those functions run.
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

Pass it in from outside, for example through an environment variable that your [workflow](#github-actions) sets:

```ts
const mode = process.env.TEST_MODE === "all" ? "all" : "select";

burstci({ mode });
```

The variable name is up to you. Without it, as on your machine, this example runs only the affected tests.

A missing or unknown `mode` runs every test and prints why.

## GitHub Actions

Add [burstci/setup](https://github.com/burstci/setup) after `actions/checkout` and before the step that runs your tests, so records are kept in the GitHub Actions cache.
It only saves and restores the records; which tests run is decided by the `mode` in your config.

```yaml
steps:
  ...
  - uses: burstci/setup@v1
  ...
  - run: npx vitest run
    env:
      TEST_MODE: ${{ github.ref_name == 'main' && 'all' || 'select' }}
```

The workflow decides the value: here `main` runs every test, and everything else (pull requests, merge queues, other branches, tags) runs only the affected ones.
The variable name and the condition are up to you; replace `main` if your default branch has another name.

## Selection report

Every run, `select` or `all`, writes why each test file ran or was skipped to `.burstci/last-selection.json` (`last-selection-<project>.json` for a project in a subdirectory, with `/` and other characters outside letters, digits, `_`, `.`, and `-` replaced by `_`, such as `last-selection-packages_web.json` for `packages/web`) and prints the path at the end of the burstci lines.
The format is described by [schemas/selection-report-v1.schema.json](schemas/selection-report-v1.schema.json), and the file itself carries `about` (how to read it) and `reasonKinds` (what each reason means), so it can be read without these docs.

An excerpt (`about`, `reasonKinds`, and some fields of `run` are left out):

```json
{
  "formatVersion": 1,
  "commitSha": "4be1…",
  "run": {
    "kind": "github-actions",
    "runUrl": "https://github.com/example/shop/actions/runs/42",
    "eventName": "pull_request",
    "baseRef": "main"
  },
  "testTool": "vitest",
  "mode": "select",
  "modeSource": "option",
  "runAll": false,
  "recordCommitSha": "9c0d…",
  "changedFiles": [{ "filePath": "src/cart.ts", "change": "modified" }],
  "selectedTestCount": 1,
  "skippedTestCount": 41,
  "selectedTests": [
    {
      "testFile": "test/cart.test.ts",
      "reasonKind": "function",
      "reasonSubject": "src/cart.ts#3",
      "reason": "function:src/cart.ts#3"
    }
  ],
  "skippedTests": ["test/user.test.ts"]
}
```

| Field                                   | Meaning                                                                                                                                   |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `commitSha`, `run`                      | The commit tested (absent before the first commit or outside a git repository) and, on GitHub Actions, the run URL, job, event, and refs. |
| `testTool`                              | The plugin that wrote the report.                                                                                                         |
| `project`                               | Directory of the test project relative to the repository root; empty for the root.                                                        |
| `mode`, `modeSource`                    | The mode, and whether it came from the option or fell back to `all` because the option was invalid.                                       |
| `runAll`, `shouldRecord`, `reason`      | Whether every test ran, whether this run records the files each test reads, and why, as printed in the log.                               |
| `recordCommitSha`, `recordCreatedAt`    | The record the selection compared against.                                                                                                |
| `changedFiles`                          | Files whose git blob hash differs from the record: `added`, `removed`, or `modified`.                                                     |
| `changedPackages`                       | Packages whose locked version differs from the record.                                                                                    |
| `selectedTestCount`, `skippedTestCount` | How many test files ran and how many did not.                                                                                             |
| `selectedTests`                         | Each test file that ran, with `reasonKind` and what it points at (`reasonSubject`).                                                       |
| `skippedTests`                          | Test files that did not run, because nothing they used in the recorded run changed.                                                       |

On GitHub Actions the report is also printed in the job log, folded in a `burstci selection report` group on one line that starts with `burstci-selection-report:`, and the step summary gets the selected tests with their reasons, the skipped tests, and the rest of the report as JSON.
To have an AI read it, give it the run link if it can open the run page, or the uploaded file below; downloading job logs through the API needs a token.

To check a selection, compare it with a run of every test on the same commit: a skipped test that fails there is a missed test, and a selected test whose reason does not hold is extra work.
For example, give an AI the run link and ask: "Read the burstci selection report in this run. List skipped tests that could be affected by the changed files, and selected tests whose reason looks wrong."

To keep the file after the job, upload it:

```yaml
- uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
  if: always()
  with:
    name: burstci-selection
    path: .burstci/last-selection*.json
    include-hidden-files: true
```

## How it works

1. **`all`** (for example on a push to main): every test runs, and burstci records the files each test file read, the paths it checked, and the directories it listed, together with the blob hash of every file in the commit.
2. **`select`** (for example on a pull request or your machine): burstci compares the recorded blob hashes with the current ones and runs the tests that read a changed file, plus new tests.
3. **Function-level selection**: with Vitest, Jest, Playwright (the test side), and bun, and with Node 22.15 or later for files loaded through Node's own module loader, burstci adds a call probe to each function while recording and keeps a hash of each function body and of each statement outside them. A test that loaded a changed file runs only if it called a changed function, or a function that uses a changed constant, class, or function of that file. Changes to comments, formatting, and types select no tests, except a test that read the source text of a function (`toString()`), and type changes in a repository that turns types into code (with Vue components, or a dependency such as `typia`). A change to an import, an export, or a statement that runs code when the file loads, a test that started a child process or worker, or a file the test also read with `fs` falls back to the whole file. bun runs test files in one process, so a test also counts the calls made by the test files that ran before it.
4. **When `select` cannot trace the dependencies**: changes that are hard to judge (a test tool config, a CI workflow, a file only the main process reads, a lockfile other than pnpm's) and a missing record run every test. Records committed to git are ignored, so a pull request cannot bring its own record. A bun test that started a subprocess or worker always runs, because burstci cannot record inside it. The same goes for any test that starts a program other than Node (a native bundler, for example), except tools such as `cat` or `grep` that read only the files named in their arguments, `git` in a repository outside yours (a temporary one without hooks or settings that run other programs, for example), and the browser Playwright launches.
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
