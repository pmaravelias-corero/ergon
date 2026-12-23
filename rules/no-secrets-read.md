---
title: Never read secrets or pull them from a cluster
summary: Missing credentials make a criterion UNVERIFIED and the verdict BLOCKED. One user-requested exception for a non-production Secret.
scope: tester, orchestrator
topics: security
origin: suite
---
Never read secret values or private keys yourself and never pull secrets from a cluster. If a criterion needs credentials you were not given, mark it UNVERIFIED, the verdict BLOCKED, and list exactly what is needed. The orchestrator asks the user for credentials before the test stage and passes the tester only approved sources and paths, never secret values. Never print env values.

The single exception: only when the user explicitly asks for it in that conversation, for one named Secret on a non-production cluster, the orchestrator may copy the named keys straight into a gitignored file with mode 0600 (for example a corelet's `.env.local.docker`) without printing the values or reading them into the conversation: pipe `kubectl get secret` through `base64 -d` into the file edit, and verify only set versus empty. Use an explicit `--context` and `-n`, never production, never a cluster the user did not name. Afterwards tell the user exactly which keys were written to which file and that the exception was used. Sub-agents never use the exception.
