---
title: corelet-security-operations is not worked on
summary: Do not clone or plan work for that CORElet; drop such tickets back to Ready.
scope: orchestrator, scout
topics: scope, jira
origin: user 2026-12-21
---
We do not work on `corelet-security-operations`. If a ticket's code lives only in that repo, do not ask to clone it and do not run it: stop the run (`ergon block KEY locate --note "dropped by user"`), move the ticket back to Ready, make sure it is not assigned to the user, and clear any fix version intake set. Tell the user in one line. Also leave such tickets out of next-ticket shortlists.
