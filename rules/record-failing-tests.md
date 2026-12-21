---
title: Record every failing test, even once
summary: File, name, one-line error, and whether it was consistent or flaky.
scope: implementer, tester, pr-handler
topics: testing
origin: suite
---
When any test fails during your fast checks, even once, record its file, name and one-line error in your artifact (`## Failing tests` section, `none` if clean) and say whether it failed on re-run (`consistent`) or passed on re-run (`flaky`, with how many runs you tried). Do not report only the final green run; the orchestrator must not have to re-run to find out what failed. Save long raw output outside the report.
