---
title: Jira resolve comments say what was fixed, nothing about what was not tested
summary: Factual and short: merged PR, what changed, test results. No "not exercised" or "still to confirm" paragraphs; post without asking.
scope: orchestrator
topics: jira, process
origin: user 2026-12-22
---
The comment posted at resolve (and the "PR opened" comment) states only what was fixed: the merged PR and commit, what changed in a few sentences, and what passed. Do not list what was not exercised, not verified, or still to be confirmed after deploy; that belongs in the PR description, where the reviewer reads it. Once the user has chosen the Root Cause, post the comment and make the transition without asking for approval of the text again (an earlier "show me the comment first" request is lifted). The after-deploy checks still go in the run's `08-resolve.md` and in your message to the user, never in Jira.
