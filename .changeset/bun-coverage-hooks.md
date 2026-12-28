---
"@burstci/bun": patch
---

`bun test --coverage` works again before bun 1.4, where it failed while recording and could hang while selecting: every test runs there, and runs without `--coverage` are still narrowed.
