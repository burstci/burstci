---
"@burstci/jest": patch
"@burstci/core": patch
---

A Jest test that starts a program other than Node, such as a shell script, now runs every time, and Node programs a Jest test starts with an environment of its own are recorded.
