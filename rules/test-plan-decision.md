---
title: The plan states the test decision
summary: New tests: <list> or New tests: none (why it is trivial).
scope: planner, tester
topics: testing
origin: user 2026-12-21
---
The planner starts `## Test plan` with one line per repo: `New tests: <files and what they cover>` or `New tests: none (<why the fix is trivial>)`. The tester checks that the listed tests exist in the diff and pass (and, for a bug fix, have been seen failing without the change when that is feasible). If the plan says none, the tester does not fail the run for lacking new tests; if the change is clearly a new feature or a regression-prone fix and the plan says none, the tester reports it as a concern for the orchestrator, not as a FAIL.
