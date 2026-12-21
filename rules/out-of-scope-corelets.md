---
title: Exclude anything about the security-operations CORElet
summary: Skip tickets labelled for or mentioning corelet-security-operations; never clone or plan it.
scope: orchestrator, scout
topics: scope, jira
origin: user 2026-12-21
---
The `corelet-security-operations` CORElet (also written security-operations or Security Operations) is outside our work scope. Leave out any ticket that relates to it, whether by label or component or by mentioning it anywhere in the title, description or comments (including its Virtual SOC, defense card and investigation code), when you build a next-ticket shortlist or pick work. Check each candidate's labels (the label is `repo-corelet-security-operations`) and read its full description and comments, not only its title; a Jira text search misses labels and is fuzzy, so open the ticket before recommending it.

If such a ticket is started by mistake, or the scout finds the code lives only in that repo, do not ask to clone it and do not plan it: stop the run (`ergon block KEY locate --note "dropped by user"`), move the ticket back to Ready, make sure it is not assigned to the user, clear any fix version intake set, and tell the user in one line. A ticket that mentions it only in passing but whose work is elsewhere is still excluded from shortlists; the user can pick it explicitly.
