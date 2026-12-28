# burstci

## Goal

- burstci runs only the tests affected by a change, and must never skip a test that the change could break.
- A change is done when `pnpm run ci` passes and, if it touches a plugin or the recorder, that tool's specs in `test/integration/<tool>/` pass on the oldest and newest supported versions.
- The recorder and plugins run inside customers' test processes, so a recording that fails is dropped and reported instead of thrown.
- When burstci cannot trace the dependencies (no record, an unreadable record, a failed hook), every test runs.
- There are two modes, `select` (run the affected tests) and `all` (run every test and record); turning burstci off means removing the plugin from the config.

## Layout

- Monorepo (pnpm workspaces): `packages/core` (recorder, selection, record store), `packages/vitest`, `packages/jest`, `packages/bun`, `packages/playwright`.
- `test/integration/<tool>/*.spec.ts` are the integration tests, run by Vitest: each builds a throwaway repository under `/tmp`, runs the real test tool on every supported version, and checks with `expect`. `test/helpers/` holds the helpers shared by every tool, and `test/integration/<tool>/helpers/` the ones for that tool.
- `test/integration/core/` tests core alone through `test/integration/core/helpers/runner.mjs`, a minimal test runner built only on core's public API.
- Running the integration tests across supported versions is the compat check.
- CI runs types, lint, secrets, workflow audit, and each integration test on one version of its tool, and the coverage check; the compat check across versions runs locally before a release.
- A file used from only one place lives in a folder together with the file that uses it.
- If the directory you work in has an `AGENTS.md`, it adds rules for that directory.

## Language

- Everything in the code is English, including identifiers, `it()` descriptions, and messages, because the repository is public.
- READMEs come in English (`README.md`) and Japanese (`README.ja.md`); the root README gives the overview and `packages/*/README` explains setup.
- Use made-up names in test examples and data, and never name real repositories, companies, or people.

## Tools and dependencies

- pnpm is the package manager and Node the runtime, so contributors need bun only for the bun integration tests.
- `.mise.toml` pins tool versions.
- Versions are pinned without `^` or `~` (`saveExact` in `pnpm-workspace.yaml`).
- The `dependencies` of published packages are ranges instead, from the oldest version the integration tests pass with to the newest tested one, so projects that only install mature releases can still install burstci.
- New dependency versions wait 7 days before use (`minimumReleaseAge`, dependabot cooldown), to keep freshly published malicious versions out.
- pnpm does not install missing peers (`autoInstallPeers: false`), because the integration tests install each test tool themselves; add a peer that the code or types need to `devDependencies`.
- GitHub Actions are pinned by commit SHA with the version in a trailing comment, because tags can be moved.
- Fix dependency bugs with `pnpm patch` under `patches/`, because edits inside `node_modules` are lost on install.
- Stay within the adopted libraries (zod, biome, TypeScript, vitest).
- Settle library behavior by reading its implementation in `node_modules`, not the README or type definitions.
- biome and tsconfig live at the root and workspaces `extends` them.
- Each package builds with tsdown, and `tsc` only type-checks (`moduleResolution: Bundler`), so relative imports carry no extension.
- tsdown keeps the source layout (`unbundle`), because the recorder and hooks are loaded by file path at run time.
- Rules that a machine can check belong in biome (`noRestrictedImports` and the like) rather than in this file.
- A biome `overrides` entry that sets a rule's `options` drops the base `options`, so restate the ones to keep.

## Git and pull requests

- Compare with `origin/main`, not `main`.
- Commit messages are Conventional Commits in English, imperative, within 50 characters.
- Every change goes through a pull request.
- Do not force push, `rebase`, or `--amend` pushed commits, because reviews go commit by commit.
- Stacked pull requests take a fix on the stage it belongs to, and the upper stages merge it in.
- Keep a pull request's title and description in step with `git diff origin/main`.
- The verification section lists only checks that actually ran, with the commit they ran on.
- Link pull requests by URL whenever you mention them.
- Reply to review comments in one or two lines, naming the commit that addressed them.
- Follow-up fixes go into the feature's open pull request, or a new one once it has merged.
- Never bypass pre-commit with `--no-verify` or `core.hooksPath`.
- pre-commit can leave formatting changes uncommitted, so check `git status` after committing.

## Releases

- A pull request that changes what a published package does adds a changeset with `pnpm changeset`, whose text becomes the changelog.
- A fix is `patch` and a new feature is `minor`. Until 1.0.0, a change that breaks existing use is also `minor`.
- Every package has the same version (`fixed` in `.changeset/config.json`), because the plugins depend on the exact version of core.
- `pnpm changeset version` turns the changesets into versions and changelogs. Merging that pull request into main starts `.github/workflows/publish.yml`, which runs CI and publishes to npm through trusted publishing. To publish after a failed release was fixed, run it by hand on main.
- After the publish, tag the commit `v<version>` and create the GitHub release from the changelog.
- npm trusts that workflow file name, the `release` environment, and the repository in each `package.json`, so change them on npm first.
- A new package needs its first version published by hand, because npm only trusts a workflow for a package that exists.

## Design and implementation

- Follow the conventions of similar existing code and past pull requests.
- When the arguments or return value of a shared function change, update and report every caller.
- Optional behavior of shared functions is opt-in through arguments.
- Use subagents when work splits into parts that need separate context or can run in parallel, and give each the goal and when it is done.
- Before opening a pull request, review the diff against `origin/main` and fix only what should block a merge.
- Confirm how external services and tools behave on their official documentation, because their versions move quickly.

## Documentation and this file

- Update the READMEs in the same pull request as the behavior they describe.
- Rules live in `AGENTS.md`; do not add `CLAUDE.md` or `CLAUDE.local.md`.
- One claim per line, at most 200 lines, no history or measurements.
- Each rule says when it applies, and why when that is not obvious.
- Fix the underlying mechanism before adding a workaround rule.
- Do not write thinking instructions or emphasis words (IMPORTANT, MUST, CRITICAL) here or in requests to subagents.

## Code style

- Pure functions are the default, and side effects (I/O, time, randomness) sit at the edges.
- Do not mutate inputs; `let` reassignment, `push`, and `Object.assign` are not used.
- No `class` or `this` (exception: subclasses of `Error`), and functions are `const` arrow functions.
- Hooks that patch Node or test tool internals may use `function` and `this` to keep the caller's receiver.
- Objects that a test tool constructs with `new` (runtimes, reporters) are built with `constructible`.
- Recorder and reporter modules may keep event state in a `Map`, a `Set`, or one state object.
- Prefer `map`, `filter`, and `reduce`, and group with `Map.groupBy`.
- The packages support Node 22.12 and later (for `require(esm)`), so use only ES2024 and Node 22.12 APIs.
- Shared logic lives in one module instead of being copied.
- `async` / `await` instead of `Promise.then()`.
- `try` / `catch` lives only in `packages/core/src/failure.ts` and, for the bun test API, `packages/bun/src/failure.ts` (the biome plugin `biome-plugins/no-try-catch.grit` rejects it elsewhere).
- Use `attempt` when the caller turns a failure into a result, and `guarded` when it falls back; `guarded` always reports the failure with a label, so nothing fails silently.
- Inside the recorder, report through `writer.reportFailure`, which the main process prints after the run instead of writing into the customer's output.
- No type assertions (`as <Type>`, non-null `!`) except `as const`.
- No `unknown` (the biome plugin `biome-plugins/no-unknown.grit` rejects it): describe values with the real library types, generics, or a zod schema.
- Results that can take different shapes are discriminated unions with a `kind` field, not optional fields that are `undefined` in one shape.
- Validate runtime values with zod, and send `JSON.parse` syntax errors to the same default.
- Read environment variables through the zod schema in `packages/core`, so a misspelled name is a type error.
- Branch on kinds with a `switch` over a union type that assigns `default` to `never` and throws.
- Bump `FORMAT_VERSION` in `packages/core` when the record format changes, so old records are re-recorded instead of misread.
- Files are kebab-case and at most 200 lines.

### Comments

- No comments in code or configuration files; intent goes into names and structure.
- The only exceptions are tool directives whose removal changes behavior (`biome-ignore`, `@ts-expect-error`, shebangs, and the like).

### Naming

- No abbreviated identifiers (`opts` → `options`, `err` → `error`, `idx` → `index`, `cb` → `callback`).
- This covers object keys, type fields, environment variables (prefixed `BURSTCI_`), and keys in files burstci writes.
- Names describe what things are, and the same meaning keeps the same name across APIs.

### Function signatures (RORO)

- Functions take one object argument, destructured with defaults, and return an object.
- The exceptions are callbacks whose shape a test tool or Node defines, and `as const` tuples.

## Modules and tests

- Do not `export` what nothing outside the module uses.
- Tests are only the black-box integration tests in `test/integration/`, so a refactor inside a module never breaks a test. There are no unit tests.
- A new behavior gets a step in an integration test that changes a file (or the environment) and checks which tests ran or what burstci printed.
- `pnpm run coverage` runs `test/integration/**/*.spec.ts` with Vitest coverage, and every line and branch must be reached. `coverage.autoAttachSubprocess` collects the child processes, and `test/helpers/point-coverage.ts` points the installed packages back at this repository. A package that runs outside Node, which V8 coverage cannot see, is excluded in `vitest.config.ts`. Code no input can reach is deleted instead of excluded.
- Check a parser on real tool output at least once, not only on hand-written fixtures.
