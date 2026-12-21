---
title: Edit PRs with the REST API
summary: gh pr edit fails on these repos; use gh api for edits and the GraphQL mutation for draft.
scope: orchestrator, pr-opener, pr-handler
topics: tooling, pull-requests
origin: user 2026-12-21
---
`gh pr edit` fails on these repos with a GraphQL "Projects (classic)" error. Edit a PR with the REST API: `gh api -X PATCH repos/<slug>/pulls/<n> -F body=@<file> -f title="..."`. Draft conversion: `gh pr ready --undo` is missing from older gh; use the GraphQL mutation `convertPullRequestToDraft` with the PR's node id (`gh pr view <n> --json id`).
