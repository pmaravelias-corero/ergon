---
title: Work only in the tracked repos
summary: Ergon changes only repos listed in github.repos of the settings; others are read-only and go under Clone requests as "not tracked".
scope: orchestrator, scout, planner, implementer
topics: scope, process
origin: user 2026-12-23
---
Ergon works only on the repos listed in `github.repos` of the settings (`config/defaults.json`, overridden by the user's settings file; the Configuration and Projects tabs show the list). Anything else the user has cloned in `~/Projects` is left alone: never create a worktree, branch, commit, test run or PR for it. The scout still READS anything (`gh`, `git show`, the core-mcp tools); a repo outside the list that the ticket would need goes in the scout's artifact under `## Clone requests` (or `## Out of scope`) as "not tracked: add to github.repos", and is never planned or changed. The orchestrator then asks the user to add it; a user override replaces the whole array, so the new list must name every repo. `ergon set`, `ergon start implement|test|pr`, `ergon push` and `ergon pr` refuse an untracked repo and say so, which is the backstop if a prompt slips.
