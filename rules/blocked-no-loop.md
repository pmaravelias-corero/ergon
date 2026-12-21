---
title: On BLOCKED, do not loop
summary: Show the user what is missing; wait or block.
scope: orchestrator
topics: testing, process
origin: suite
---
`BLOCKED`: do not loop. Show the user what is missing (docker down, host unreachable, profile unconfigured, credentials a criterion needs) and either wait for them to fix it and re-run the tester, or `ergon block`.
