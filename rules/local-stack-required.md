---
title: The local stack is required by default
summary: Runtime changes must be exercised on the real stack; skipping needs a named category.
scope: orchestrator, planner, tester
topics: testing
origin: suite
---
The local stack is required unless the work is truly untestable locally (named skip categories are in the test profile's `Local stack` section). The planner marks each repo `<repo>: REQUIRED` or `<repo>: NOT REQUIRED: <category>` and REQUIRED is the default for anything that can change runtime behavior. The tester must RUN a REQUIRED stack and may not downgrade it or skip it for convenience; never claim PASS on unit tests alone for a runtime change. If `profiles/stacks/<repo>.md` exists, follow it. If the plan lists credentials or access the stack needs (a GitHub App, a cluster secret, a token), the orchestrator asks the user for them BEFORE the test stage.
