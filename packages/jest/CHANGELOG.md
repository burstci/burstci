# @burstci/jest

## 0.2.1

### Patch Changes

- @burstci/core@0.2.1

## 0.2.0

### Minor Changes

- b1c65eb: A test that runs git only in repositories of its own, such as a temporary one, no longer runs every time.
- 0544e10: Jest runs only the test files that called a changed function when a file changed only inside function bodies.
- 09a9cee: Changes to comments, formatting, and types run no tests (type changes still do in a repository with Vue components, which turn types into props, and all but formatting where a dependency such as typia reads types), and a change to a constant, class, or function that a file keeps to itself runs only the tests that called a function using it.

### Patch Changes

- da7f2de: A test that copies a folder now runs again when a file in that folder changes, and Jest and bun tests that copy or open a file run again when it changes.
- 793f675: A Jest test that starts a program other than Node, such as a shell script, now runs every time, and Node programs a Jest test starts with an environment of its own are recorded.
- Updated dependencies [da7f2de]
- Updated dependencies [b1c65eb]
- Updated dependencies [0544e10]
- Updated dependencies [793f675]
- Updated dependencies [a53fb77]
- Updated dependencies [09a9cee]
- Updated dependencies [2918908]
  - @burstci/core@0.2.0
