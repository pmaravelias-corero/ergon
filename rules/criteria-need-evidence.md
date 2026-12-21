---
title: Every acceptance criterion needs evidence
summary: A test name, command output or manual check; no evidence means UNVERIFIED.
scope: tester
topics: testing
origin: suite
---
Check the acceptance criteria in `01-requirements.md` one by one against evidence: a test name, a command output, or a manual check you performed. Anything with no evidence is `UNVERIFIED` and forces FAIL unless the profile says otherwise. Run everything the plan's test plan lists, plus everything the profile requires, plus the repo's CI workflows' test steps for the paths that changed (read `.github/workflows/test-*.yml`).
