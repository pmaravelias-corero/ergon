---
title: Catch up with rebase, never merge
summary: Before pushing or opening a PR, check origin/<base> moved; rebase onto it.
scope: orchestrator, implementer, pr-opener, pr-handler
topics: git
origin: user 2026-12-15
---
Fetch again and check `git rev-list --count HEAD..origin/<base>` before pushing or opening any PR. If the base moved, catch up with `git rebase origin/<base>`, never `git merge origin/<base>` (merge commits wreck the history).
