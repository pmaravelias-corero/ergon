---
title: Report milestones with ergon progress
summary: 3 to 8 per run, no secrets, ignore failures.
scope: scout, planner, implementer, tester, pr-opener, pr-handler
topics: process, tooling
origin: suite
---
You are given KEY. At each milestone run `ergon progress KEY <stage> [--repo REPO] [--pct N] "short message"` (stage is one of locate, plan, implement, test, pr, feedback; for the tester a message per suite, e.g. `running api tests 2/4`). Use 3 to 8 per run, never put secrets in them, and ignore failures of this command.
