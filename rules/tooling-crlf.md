---
title: Preserve CRLF when rewriting a PR body
summary: Read and write bytes, replace whole lines.
scope: orchestrator, pr-opener, pr-handler
topics: tooling, pull-requests
origin: user 2026-12-21
---
PR bodies written by the opener use CRLF line endings. When rewriting one, read and write bytes and replace whole lines, or the whole description shows as changed.
