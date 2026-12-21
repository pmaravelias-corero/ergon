---
title: Keep PRs minimal
summary: Only what the ticket needs: no drive-by changes, no refactors, no new dependencies.
scope: orchestrator, planner, implementer, pr-handler
topics: scope, pull-requests
origin: suite
---
Make the smallest diff that fixes the ticket so the PR carries no noise: only what the ticket needs, no refactors, renames, formatting changes or drive-by cleanups, and no new dependencies. Tests follow the test policy (`test-policy`). Never let a stage install libraries or run slow installs it can avoid; reuse the existing node_modules. Keep every review fix minimal as well.
