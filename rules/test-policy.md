---
title: Test new features and regression-prone fixes; trivial fixes need none
summary: Use the repo's own framework, a separate commit, no new tooling.
scope: orchestrator, planner, implementer, tester, pr-handler
topics: testing
origin: user 2026-12-21
---
New features get tests. Bug fixes get a regression test when they risk regressing: logic or branching, data handling, security, anything that has broken before or that other code depends on. A trivial fix (a couple of lines, a wording or config change, a removed registry entry) needs no new test unless the ticket or a reviewer explicitly asks. Use the repo's existing test framework and patterns; no new test tooling, config or dependencies. Put the tests in their own commit after the fix (`KEY: add tests for <what>`, or `KEY: PR feedback: add tests for <what>` in a review round). A reviewer's remark about missing tests on a trivial fix is a NOT_FIX with the reason, unless the reviewer explicitly asks.
