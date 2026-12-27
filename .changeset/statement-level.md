---
"@burstci/vitest": minor
"@burstci/jest": minor
"@burstci/playwright": minor
"@burstci/bun": minor
"@burstci/core": minor
---

Changes to comments, formatting, and types run no tests (type changes still do in a repository with Vue components, which turn types into props, and all but formatting where a dependency such as typia reads types), and a change to a constant, class, or function that a file keeps to itself runs only the tests that called a function using it.
