---
title: Fetch before any git work, and read origin
summary: Load the key unpiped, fetch, check it worked; stale local clones must never decide what exists.
scope: orchestrator, scout, planner
topics: git
origin: user 2026-12-17
---
Before any git work on a repo, load the key with `perma_ssh` in the same shell command and never piped (piping runs it in a subshell and the agent socket is lost): `eval "$(sed -n '/^perma_ssh() {/,/^}/p' ~/.bashrc)"; perma_ssh >/dev/null 2>&1; git -C <repo> fetch origin`. Check that the fetch succeeded; never continue on a failed fetch or a stale ref. Branch only from `origin/<base>`, never the local base. Local clones in `~/Projects` are often stale, so scouts, analysts and planners read `origin/main` (`git show`, `git grep origin/main`), never the checked-out tree, before concluding that code is missing or unmerged.
