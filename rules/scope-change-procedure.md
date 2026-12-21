---
title: When scope changes mid-run, split cleanly
summary: Drop the repo, draft the PR, open the follow-up ticket, fix the descriptions.
scope: orchestrator
topics: scope, jira, pull-requests
origin: user 2026-12-21
---
Sometimes the team decides a repo or part of the work must wait after PRs are open. Then:

1. Confirm with the user which repos stay. `ergon set KEY drop-pr=<repo>` forgets a repo's PR and worktree in the run (it leaves the PR and the worktree directory alone).

2. For a PR that stays open: comment why, convert it to draft so it cannot be merged by accident, retitle it and fix its description for the new ticket, and note that its branch name keeps the old key. Re-check any claim in it that depended on another PR that was narrowed.

3. Create the follow-up ticket (`jira-create-recipe`), link it to the original with "Relates to", and comment on the original: what is done here, what moved, and the new key.

4. Remove the dropped PR's links from the PRs that stay, and the reverse, so the descriptions do not go stale. Prefer one `Related PRs` section over sibling mentions scattered in the text.

5. Resolve the original ticket only for what shipped, and say in the resolve comment what moved.
