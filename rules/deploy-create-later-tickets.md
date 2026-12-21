---
title: Create the later-phase tickets when the plan is approved
summary: So the removal is tracked and cannot be forgotten, blocked by the phase before it.
scope: orchestrator
topics: deployment, jira
origin: user 2026-12-21
---
When a plan with later phases is approved, create those tickets then (see `jira-create-recipe`), so they are not forgotten, and link each to the phase it depends on with `5 - Blocks` (check the direction afterwards with `getJiraIssue`). State the precondition in the description: "Do not start until <KEY> is merged and promoted to production on all clusters."
