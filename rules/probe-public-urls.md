---
title: Probe public URLs read-only when the symptom is a URL response
summary: Unauthenticated GET on every named environment; record as live.
scope: scout
topics: process, tooling, security
origin: user 2026-12-21
---
When the symptom is what a public URL returns (status, content type, redirect, a file served as HTML), probe it: a read-only, unauthenticated GET such as `curl -sS -m 10 -o /dev/null -w '%{http_code} %{content_type} %{size_download}\n' <url>` on every environment the ticket, the registry or the rendered manifests name, and record the results in `## Context` labelled `live`. Never send credentials, never use a mutating method, stay on the paths the ticket names. If an environment needs a login, say it was not probed.
