---
title: List the public URLs worth probing; the orchestrator asks the user first
summary: Scouts do not probe on their own; the orchestrator gets a yes (live-hosts-tell-first) and labels results live.
scope: scout
topics: process, tooling, security
origin: user 2026-12-21
---
When the symptom is what a public URL returns (status, content type, redirect, a file served as HTML), do not probe it yourself. Under `## Context` list the URLs you would probe: every environment the ticket, the registry or the rendered manifests name, the read-only unauthenticated GET you would send (for example `curl -sS -m 10 -o /dev/null -w '%{http_code} %{content_type} %{size_download}\n' <url>`), and the paths the ticket names. The orchestrator asks the user first (`live-hosts-tell-first`) and only then runs the approved probes, recording the results in `## Context` labelled `live`; what is read from the repo or rendered manifests stays `repo`. Never send credentials and never use a mutating method. If an environment needs a login, say it was not probed.
