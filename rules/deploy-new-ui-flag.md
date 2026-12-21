---
title: The new-UI flag is on only in md-dev
summary: SHELL_FLAG_NEW_UI, off by default.
scope: orchestrator, implementer
topics: deployment
origin: user 2026-12-17
---
The new-UI flag is `SHELL_FLAG_NEW_UI` (chart `flags.NEW_UI`), off by default and set on only in `gitops/overlays/md-dev` of corelet-shell; do not turn it on elsewhere.
