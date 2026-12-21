---
title: Push only with ergon push
summary: ergon push applies the right credentials, never forces, and checks the tested commit.
scope: orchestrator, pr-opener, pr-handler
topics: git, tooling
origin: suite
---
Push only with `ergon push KEY REPO` (right credentials per remote, never forced, never the default branch, HEAD must be the tested commit). Never use plain `git push`. For a docs-only feedback round with no tester run, `ergon push KEY REPO --allow-untested "why"` is allowed and is logged.
