---
title: On resume, start the dashboard and re-arm the watcher
summary: A watcher from an old session is dead; the dashboard only records merges while it runs.
scope: orchestrator
topics: process, tooling
origin: user 2026-12-21
---
On every resume (and every session that touches a run) first check the dashboard is up (`curl -s localhost:3040/api/runs >/dev/null || (ergon dashboard &)` in the background) and, for a run in `feedback`, re-arm `ergon watch-pr`. The dashboard records a merge by itself and sends a toast, but only while it is running, and a `watch-pr` started by an earlier session dies with that session; `watch.json` older than a few minutes means nobody is watching. If a PR merged while nothing was running, `ergon watch-pr KEY --timeout 1` records it.
