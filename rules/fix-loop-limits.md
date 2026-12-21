---
title: Fix loop: failing test names go to the implementer, three cycles at most
summary: Never re-run a suite only to see what failed.
scope: orchestrator
topics: testing, process
origin: suite
---
On `FAIL`, loop back to the implementer with the report's `### Failing tests` (names, errors, consistent or flaky); never re-run a suite just to find out what failed. Surface every `flaky` entry to the user in one line, even on PASS, so it is not decided silently. Re-run the tester only after the code changed. Maximum 3 implement/test cycles per repo; after that `ergon fail` and ask the user.
