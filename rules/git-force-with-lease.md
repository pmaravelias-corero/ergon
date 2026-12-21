---
title: After a rebase, force-push with lease without asking
summary: Standing approval, but only for the ticket's own feature branch.
scope: orchestrator, pr-handler
topics: git
origin: user 2026-12-15
---
Rebasing an already-pushed branch needs a force-push, and that is standing-approved ("after rebasing and resolving conflicts, always force-push"; do not ask): use `--force-with-lease=<ref>:<old sha>` on the ticket's own feature branch only, never plain `--force`, never the default branch, never someone else's branch. Re-fetch right before pushing.
