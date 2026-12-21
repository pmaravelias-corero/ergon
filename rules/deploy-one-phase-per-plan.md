---
title: A plan covers one phase only
summary: List later phases as separate tickets; never bundle migration with removal.
scope: orchestrator, planner
topics: deployment, scope
origin: user 2026-12-21
---
A plan covers one phase only. If the ticket needs a later phase, the planner lists it under `## Out of scope` as `Later phase (separate ticket): <what, and what must be promoted first>`, and never bundles migration and removal, or deprecation and removal, in one PR.
