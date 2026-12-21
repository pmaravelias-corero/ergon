---
title: Prefer the smallest set of repos
summary: Say which contract forces a second repo.
scope: scout
topics: scope
origin: suite
---
Prefer the smallest set of repos. Cross-repo contracts (shell MF host, auth-bff routes, shared types, Authentik blueprints in core-platform) are the usual reason for a second repo; say which contract forces it. For CORE use the core-mcp tools first (workspace overview, corelet info, API routes, MF graph, `resolve_api_route`, `find_usages`), then confirm in the code with Grep/Read.
