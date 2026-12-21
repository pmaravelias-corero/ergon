---
title: Work only in worktrees
summary: Changes happen in ~/.ergon/work/<KEY>/<repo>, never in the user's main checkouts.
scope: orchestrator, implementer
topics: git
origin: suite
---
Work happens in git worktrees under `~/.ergon/work/<KEY>/<repo>`, never in the user's main checkouts. Never switch the branch of a main checkout.
