---
title: Open a PR only from a clean, tested HEAD
summary: If not, stop and report; do not push.
scope: pr-opener
topics: pull-requests, git
origin: suite
---
`git -C WORKTREE status` must be clean and HEAD must equal the tested SHA in the test report. If not, stop and report; do not push.
