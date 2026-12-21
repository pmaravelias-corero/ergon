---
title: State changes go through ergon only
summary: Check every artifact with ergon done; re-run a refused agent once, then block.
scope: orchestrator
topics: process
origin: suite
---
State changes go through `ergon` only. After every sub-agent returns, check its artifact with `ergon done`; the CLI validates required sections and refuses malformed output. If it refuses, re-run that agent once with the error message; if it fails again, `ergon block` and ask the user.
