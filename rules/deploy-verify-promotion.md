---
title: Verify promotion from the GitOps repos
summary: Compare the deployed commit per environment with the merge commit, and check the tier flags.
scope: orchestrator
topics: deployment, tooling
origin: user 2026-12-21
---
The rendered GitOps repos carry the deployed commit. Per environment, read the corelet's manifest (`gh api repos/corero-eng/deployment-platform-dev/contents/<env>/<name>.yaml`, and the `deployment-platform-stage` and `deployment-platform-production` repos) and compare the `app.kubernetes.io/version` annotation with the phase's merge commit; it is deployed there when that commit is an ancestor of the annotated one (`gh api repos/<slug>/compare/<merge sha>...<annotated sha> --jq .status` is `ahead` or `identical`). Also check the tier flags in the repo's sync workflow (`ENABLE_STAGE`, `ENABLE_PRODUCTION`): a tier that is switched off never receives the change. Report a table of environment, deployed commit and verdict to the user, and let the user decide; if a cluster has not got the migration, the removal waits.
