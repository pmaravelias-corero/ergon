---
title: A push needs the tested commit
summary: Only a docs-only round with a reason may use --allow-untested.
scope: cli
topics: git, testing
origin: suite
enforced_by: is not the tested commit
---
A push needs HEAD to be the tested commit; only a docs-only round with a stated reason may pass --allow-untested.
