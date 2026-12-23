---
title: Clean up worktrees after resolve, never with sudo
summary: Remove them with git; root-owned files need a throwaway container.
scope: orchestrator
topics: git, security
origin: suite
---
After resolve, remove the current round's worktrees and every earlier round's (`ergon round` keeps them listed in `meta.rounds[].worktrees`): `git -C ~/Projects/<repo> worktree remove --force <worktree path>` (usually `~/.ergon/work/KEY/<repo>`) per repo (the user's main checkouts are untouched; the remote branch is left alone). If removal fails with permission errors, files in the worktree are root-owned (a container wrote into it). Never use `sudo`. Check `find <worktree> -user root | head`, delete them with a throwaway container (`docker run --rm -v <worktree>:/w alpine sh -c 'rm -rf /w/<path>'`, naming only the root-owned paths found), then retry the worktree remove and run `git -C ~/Projects/<repo> worktree prune`.
