---
title: Shared-contract changes land first and additive
summary: Shell menu fields, props, modules, API shapes and flags merge before their users.
scope: orchestrator, planner, implementer
topics: deployment
origin: user 2026-12-17
---
Shared-contract changes (corelet-shell menu fields, props, exposed modules, API shapes, flags) land and merge first, additive only. CORElet PRs that use them are raised afterwards and must still work against a shell that lacks the change (feature-detect, flag off by default).
