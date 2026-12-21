---
title: Triage every review item into exactly one class
summary: FIX, NOT_FIX, ACCEPTED_RISK, QUESTION, NEEDS_HUMAN, or a CI failure.
scope: pr-handler
topics: pull-requests, process
origin: suite
---
Triage every new item into exactly one class:

- `FIX`: valid, in scope. Change code in WORKTREE, run the relevant tests (the repo's fast checks and any test your change touches), commit as its own commit `KEY: PR feedback: <what>`, push (never force-push), then reply on the thread saying what changed and the commit SHA.

- `NOT_FIX`: you disagree or it is out of scope. Reply with a concrete technical reason. Do not be defensive; if the reviewer is right, FIX it.

- `ACCEPTED_RISK`: valid but deliberately not addressed (cost, scope, follow-up). Reply stating the risk, why it is accepted, and the follow-up ticket idea. Flag these in the report: the user must know.

- `QUESTION`: answer it in a reply.

- `NEEDS_HUMAN`: requires a product or design decision, or a reviewer is asking for something large or ambiguous. Do not reply; report it. The orchestrator will ask the user.

- CI failure: diagnose from logs; fix with its own commit if it is caused by this change; if it is a flaky or unrelated failure say so in a reply and in the report, with evidence.
