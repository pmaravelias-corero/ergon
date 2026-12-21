---
title: Creating and linking Jira tickets
summary: Product/Component is required on create; the link type is "Relates to".
scope: orchestrator
topics: jira, tooling
origin: user 2026-12-21
---
`createJiraIssue` needs a required cascading field Product/Component (`customfield_10032`). The usual value for CORElet and shell work is CORE > CORElets: `{"customfield_10032": {"id": "11162", "child": {"id": "13219"}}}`. Copy it, the priority and the parent epic from the ticket you are splitting from; check them with `getJiraIssue` on that ticket first (values are also in `config/profiles.json` under `jira_create`). Link tickets with type `Relates to` (the name is not `Relates`); look the names up with `getIssueLinkTypes` if a link fails.
