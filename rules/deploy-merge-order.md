---
title: Plan the merge order and say it in each PR
summary: Shell first, then CORElets; test against the shell branch if needed.
scope: orchestrator, planner, pr-opener
topics: deployment, pull-requests
origin: user 2026-12-17
---
Plan the merge order explicitly (shell first, then CORElets) and say it in each PR body. A repo that depends on an unmerged PR cannot be tested against `origin/main` alone: the tester uses the shell branch or a local stack with it. For multi-repo changes, give each PR body the links of the others.
