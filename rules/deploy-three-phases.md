---
title: Breaking a contract takes three phases, three tickets
summary: Add and deprecate, then migrate, then remove; each promoted everywhere first.
scope: orchestrator, planner
topics: deployment, scope
origin: user 2026-12-21
---
Breaking a contract takes three phases, each its own PR and its own Jira ticket, and each must be merged, deployed and promoted to production on all clusters before the next one starts:

1. **Add and deprecate.** Introduce the new API, prop, route or field next to the old one, additive only, and mark the old one deprecated.

2. **Migrate.** Move the consumers (the CORElets) to the new one. Each must still work against a shell that lacks phase 1.

3. **Remove.** Delete the deprecated path. This is the dangerous step, so it is always a separate ticket and is not worked on until phases 1 and 2 are verified fully promoted. Merging the removal soon after the migration, before the migration reaches every cluster, breaks any cluster still running the old consumers.
