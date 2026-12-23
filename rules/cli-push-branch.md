---
title: Only the repo's own ticket branch can be pushed
summary: The worktree must be on the ticket branch.
scope: cli
topics: git
origin: suite
enforced_by: but the branch for ${repo} is
---
Only the repo's own ticket branch can be pushed: `meta.branches[repo]` if set (`ergon set KEY branch.<repo>=...`), else the run's `branch`.
