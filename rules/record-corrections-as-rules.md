---
title: Record every correction as a rule
summary: When the user corrects you or states a rule, write it into rules/ the same session.
scope: orchestrator
topics: process
origin: user 2026-12-21
---
When the user corrects you or states a rule (how to do something, what never to do, a preferred approach), write it as a rule file in `rules/` the same session (`ergon rules new <id>`, fill in title, summary, scope and the description, origin `user <date>`), run `ergon rules sync`, and say in one line which rule you added. Memory alone is not enough: sub-agents never read it, and a rule that lives only in a chat gets repeated.
