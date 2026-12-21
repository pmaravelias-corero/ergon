---
title: Address automated review feedback unless it is fundamentally wrong
summary: Fix the Claude review's points, including readability ones; push back only with a concrete reason.
scope: orchestrator, pr-handler
topics: pull-requests, process
origin: user 2026-12-21
---
Treat the automated review (the Claude Code Review job and similar bots) as feedback to act on, not to argue with. Fix every point that is valid, including readability and consistency remarks, unless it is fundamentally wrong (the claim does not match the code, or following it would break something). Do not file style points as NOT_FIX just to keep the diff small: a bot that repeats a point after the first round is telling you it still stands. When you do push back, check the claim against the code first and give a concrete reason. The reviews are edited in place and re-run after every push, so after each push wait for the review to finish and handle it before the PR is considered quiet; a watcher that has not seen the finished review has not seen the feedback.
