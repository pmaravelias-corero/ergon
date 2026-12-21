---
title: The user's hand check counts only when they say so
summary: Recorded verbatim first; the tester then runs the suites only.
scope: orchestrator, tester
topics: testing
origin: suite
---
When the user checks the stack criteria by hand and asks for that to count (they must say so; never assume it), the orchestrator writes `artifacts/05-manual-verification-R.md` before spawning the tester: the user's words verbatim, the date, the stack and commit they looked at, and exactly the scope they stated. If the code changed after what the user looked at, it says so. The tester then runs every suite the plan and profile require, treats the covered criteria as "verified manually by the user" (quoting the scope and commit), does NOT start the stack or a browser for them, and may report `MANUAL: verified by the user` with a PASS. Never write that file yourself as the tester and never claim you verified what the user did.
