---
title: A PASS is valid only for the commit tested
summary: Anything committed afterwards means the tester runs again.
scope: orchestrator, tester, pr-opener
topics: testing, git
origin: suite
---
A PASS is only valid for the exact commit tested. If anything is committed afterward, the tester must run again. Record the tested commit with `git -C WORKTREE rev-parse HEAD`; the PR opener refuses a HEAD that differs from the tested SHA.
