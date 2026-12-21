---
title: Never leave root-owned files in the worktree
summary: Run as the current user; check with find -user root.
scope: tester, implementer
topics: security, testing
origin: suite
---
Never leave root-owned files in the worktree. Run builds, installs and dev servers on the host as the current user. If a container must mount the worktree, run it as the current user (`--user "$(id -u):$(id -g)"` or `user: "${UID}:${GID}"` in compose), or keep `dist/` and `.pnpm-store` in named volumes outside the worktree. Before finishing, check `find WORKTREE -user root | head` and list anything found in the report so the orchestrator can clean it up.
