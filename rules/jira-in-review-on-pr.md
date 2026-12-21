---
title: Move the ticket to In Review when the PR is raised
summary: Every run, as soon as the PR exists.
scope: orchestrator
topics: jira, process
origin: user 2026-12-14
---
When the PR is raised, post the link as a Jira comment ("PR opened: <url>") and move the ticket to "In Review": `getTransitionsForJiraIssue`, look the id up by name (it was 31 from In Progress), `transitionJiraIssue`, then sync Jira. Do this as soon as the PR is raised, every run.
