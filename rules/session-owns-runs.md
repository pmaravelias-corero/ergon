---
title: The Claude session owns the runs; nothing else acts on them
summary: One actor: the /ergon session watches, wakes on a merge or review, and acts. The dashboard only shows state.
scope: orchestrator
topics: process, tooling
origin: user 2026-12-22
---
Ergon runs only inside a Claude Code session (`/ergon KEY`); nobody runs `ergon` commands by hand in a separate terminal. The session is the only thing that watches PRs and acts: it runs `ergon watch` in the background for every run with an open PR, and a merge, new review feedback or a failing check wakes it. On a merge it carries straight on to resolve; it asks the user only for what it must not guess (the Root Cause) and tells them with `ergon notify KEY "<message>"`, which sends a clickable desktop toast that opens the run in the dashboard. The dashboard is a viewer the session starts: it shows state and takes plan-gate approvals, and it must not watch, notify, write state or act on its own. Never arm a watcher from the dashboard and never leave a run waiting for the user to notice a merge.
