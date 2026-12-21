---
title: Every change must survive mixed versions
summary: Merged PRs deploy dev-tier first; stage and production each need an approval.
scope: orchestrator, planner
topics: deployment
origin: user 2026-12-21
---
When a PR merges, the repo's `sync-manifest-to-gitops.yml` workflow ("Sync Manifests to GitOps Repositories") deploys the new manifest across the dev-tier clusters (dev, md-dev, pi-dev, pm-dev). Promotion to stage needs an approval, and promotion to production needs another. The shell and each CORElet deploy separately and on their own schedule, so at any moment different components run different versions. Every change must therefore work against both the old and the new version of the other side until it has been promoted everywhere.
