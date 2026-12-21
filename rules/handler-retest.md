---
title: Re-test a review round that changed code
summary: Trivial changes use the handler's fast checks.
scope: orchestrator
topics: testing, pull-requests
origin: suite
---
Because handler commits change HEAD after the PR is opened, they must pass the same checks. If a feedback round touched code, run the tester on that repo again (a new `ergon start KEY test --repo R` cycle) before the handler pushes whenever the change is more than trivial; for trivial changes (comments, naming, docs) the handler's own fast checks are enough.
