---
title: Complete a Story, Resolve a Bug, with the required fields
summary: Look the transition up by name; never guess Root Cause or build numbers.
scope: orchestrator
topics: jira
origin: user 2026-12-10
---
Find the transition to the profile's `resolved_transition` ("Resolved") with `getTransitionsForJiraIssue`. Bugs offer "Resolved"; Stories do not, so for a Story use "Complete" and set the required field Development Resolution to "Done/Fixed" (customfield_10047, option id 10269; look it up with `expand=transitions.fields` if it fails). For a Bug, "Resolved" requires Development Resolution (Done/Fixed, id 10269), Root Cause (customfield_10046) and Fixed in Build # (customfield_10048, a number); ask the user for Root Cause and the build number with AskUserQuestion, never guess them. Transition ids depend on the current status, so look the id up by name every time and do not use the "Duplicate" transition that also leads to Resolved. If neither is available from the current status, tell the user which transitions are available and ask; never force an unrelated transition.
