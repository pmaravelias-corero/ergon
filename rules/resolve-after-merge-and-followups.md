---
title: Resolve only after every PR and follow-up PR is merged
summary: Main PRs merged, no open follow-up PR.
scope: orchestrator
topics: process, jira, pull-requests
origin: user 2026-12-15
---
Resolve is allowed only when all PRs are merged (`ergon start KEY resolve` enforces it for the main PRs). Follow-up PRs (`ergon pr --followup`) count too: run `ergon followups KEY --refresh` and do not resolve while any follow-up is still open.
