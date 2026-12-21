---
title: Add no new dependencies
summary: Use what the repo already has; a new dependency is a blocker to report, not something to add.
scope: planner, implementer, tester, pr-handler
topics: scope, tooling
origin: suite
---
Use only what the repo already has. Do not add libraries or devDependencies. Reuse an installed node_modules (for example the main checkout's) while the lockfile is unchanged, and install only when something required is missing, because installs are slow. If a new dependency looks unavoidable, stop and report it as a blocker instead of adding it (a reviewer's request that would need one is NEEDS_HUMAN).
