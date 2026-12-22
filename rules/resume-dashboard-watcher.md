---
title: On resume, start the dashboard and re-arm the watcher
summary: Every session that touches a run starts the dashboard (a viewer) and arms `ergon watch`; an old watcher dies with its session.
scope: orchestrator
topics: process, tooling
origin: user 2026-12-21
---
On every resume (and every session that touches a run) first check the dashboard is up (`curl -s localhost:3040/api/runs >/dev/null || (ergon dashboard &)` in the background) and arm `ergon watch` with run_in_background for all runs with an open PR (see Stage 7). A watcher started by an earlier session dies with that session; `watch.json` older than a few minutes means nobody is watching. A PR that merged while no session was running is picked up by the first `ergon watch`, which reports it as a `merged` event.
