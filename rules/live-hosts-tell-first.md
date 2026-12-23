---
title: Tell the user before touching a live or customer-facing host
summary: Name the hosts and the request, wait for a yes; a yes covers only what was named. Sub-agents need the approval in their prompt.
scope: all
topics: process, security
origin: user 2026-12-23
---
Before sending any request to a live host (a corelets host, an environment's UI or API, anything customer-facing, in any tier), the orchestrator tells the user which hosts and which request (for example one unauthenticated GET of a remoteEntry.js) and waits for a yes. A yes covers only the hosts and requests named. Repo reads (the GitOps repos via `gh`, `git`) are not live-host requests. Sub-agents never send requests to live hosts unless the orchestrator's prompt names the hosts and says the user approved; otherwise they list what they would probe and leave it to the orchestrator.
