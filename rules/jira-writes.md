---
title: Know which Jira writes are allowed
summary: Transitions, the stage comments, and tickets or links the user asked for; nothing else.
scope: orchestrator
topics: jira
origin: user 2026-12-21
---
Syncing Jira is read-only. The Jira writes this suite makes are: the status transitions (In Progress at intake, In Review when the PR is raised, Complete or Resolved at resolve), the comments described in the stages, and tickets and links for split-off or later-phase work (see `scope-change-procedure` and `deploy-create-later-tickets`). Create a ticket or link only after the user asked for it or approved a plan that lists it; never edit a ticket's description or fields otherwise.
