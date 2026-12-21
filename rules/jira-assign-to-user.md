---
title: Assign the ticket to the user when work starts
summary: At intake, set the assignee to the user; never leave a started ticket unassigned.
scope: orchestrator
topics: jira, process
origin: user 2026-12-21
---
When intake moves a ticket to In Progress, also assign it to the user (`editJiraIssue` with `{"assignee": {"accountId": "<their id>"}}`; the id is the author of any comment you post, or look it up with `atlassianUserInfo`). A ticket that is In Progress or In Review with no assignee is a miss: check the assignee whenever you sync Jira and set it if empty. Exception: a ticket dropped by the user stays unassigned (see `out-of-scope-corelets`). Sync Jira afterwards so the dashboard shows the assignee.
