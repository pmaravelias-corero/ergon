---
title: Never clone without approval
summary: The scout lists clone requests; only the user can approve cloning a repo outside ~/Projects.
scope: orchestrator, scout
topics: scope, security
origin: suite
---
Never clone anything outside `~/Projects` without the user's explicit approval for that specific repo. The scout does not clone: if a needed repo is not in `~/Projects`, it lists it under Clone requests with its probable clone URL (from the profile's `clone_url_template` in `ERGON_ROOT/config/profiles.json`) and why it is needed, and the orchestrator asks the user.
