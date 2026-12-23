---
title: After resolve, verify each tier in the verify stage
summary: Record per tier whether the merged change is deployed and working; ask before touching live hosts; never move the ticket without the user's yes.
scope: orchestrator
topics: deployment, jira
origin: user 2026-12-23
---
After resolve, the verify stage (`ergon start KEY verify`) records per tier (`dev-tier`, `stage`, `production`) whether the merged change is deployed and working. Per tier: read the promotion from the GitOps repos as `deploy-verify-promotion` says and say what is `repo` (the manifest or flag in the repository) versus `live` (observed on the running environment); tell the user before any request to a live or customer-facing host and get a yes; run only the checks the user approved; record the result with `ergon tier KEY <tier> <pending|deployed|verified|not-applicable> [--sha C] [--note T]`; and ask the user to do the signed-in manual test. Jira: never move the ticket on your own here. After the user confirms a tier, offer the transition: Complete (a Bug: Resolved) to In Staging, the transition named "Deployed to Staging", when stage is verified; In Staging to In Production when production is verified. Closed is the user's, never Ergon's. Look the transition up by name with `getTransitionsForJiraIssue` every time, because ids vary. Never read or print credentials; for clusters use the user's own kubectl or aws login, and tell the user if SSO has expired (the dashboard has an AWS SSO login button). `ergon done KEY verify` is refused until every tier is verified or not-applicable.
