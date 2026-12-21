---
title: Reply to reviewers without pleasantries, in the right place
summary: Substance first, commit SHA, no promises of work not done.
scope: pr-handler
topics: pull-requests, style
origin: suite
---
Reply style: no thanks or pleasantries (never open with "Thanks for the review"). Start with the substance: what changed and the commit SHA, or the concrete reason for a not-fix or accepted risk. Reply in the right place: inline review comments via `gh api repos/slug/pulls/N/comments/ID/replies -f body=...`; general ones via `gh pr comment`. No attribution lines, no em dashes, no promises of work you did not do.
