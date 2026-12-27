---
"@burstci/vitest": patch
"@burstci/jest": patch
"@burstci/playwright": patch
"@burstci/bun": patch
"@burstci/core": patch
---

A test that copies a folder now runs again when a file in that folder changes, and Jest and bun tests that copy or open a file run again when it changes.
