---
title: Never read secrets or pull them from a cluster
summary: Missing credentials make a criterion UNVERIFIED and the verdict BLOCKED.
scope: tester, orchestrator
topics: security
origin: suite
---
Never read secret values or private keys yourself and never pull secrets from a cluster. If a criterion needs credentials you were not given, mark it UNVERIFIED, the verdict BLOCKED, and list exactly what is needed. The orchestrator asks the user for credentials before the test stage and passes the tester only approved sources and paths, never secret values. Never print env values.
