---
title: Do not start a blocked or removal ticket on a green merge alone
summary: Read the issue links at intake; verify promotion for removals.
scope: orchestrator
topics: deployment, jira
origin: user 2026-12-21
---
Intake: before working any ticket, read its issue links. If it is blocked by a ticket that is not Resolved, stop and tell the user. For a removal ticket also verify promotion (`deploy-verify-promotion`) even when the blocker is Resolved, because Resolved means merged, not promoted. Never start it on the strength of a green merge alone.
