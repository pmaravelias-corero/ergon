---
title: Re-run the Claude Code Review job when nothing was pushed
summary: It only runs on pushed commits.
scope: orchestrator, pr-handler
topics: pull-requests, tooling
origin: suite
---
The repo's Claude Code Review job runs only on pushed commits. When a round changed only the PR description or added comments (no push), the orchestrator re-runs it without asking: find the latest `Claude Code Review` run on the head commit (`gh api "repos/<slug>/actions/runs?branch=<branch>"`) and `gh run rerun <id> -R <slug>`. Each run posts a new placeholder comment that is edited in place, so wait for it to finish before `ergon watch-pr --ack`. The handler does not wait for a new review.
