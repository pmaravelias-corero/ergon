---
title: Take the lock for shared fixed-port stacks
summary: ergon lock acquire / release, always released, even on failure.
scope: tester
topics: testing, tooling
origin: suite
---
Use `ergon lock acquire <name>` / `release` for shared fixed-port stacks as the profile directs (for example `ergon lock acquire core-dev-stack --holder <KEY>`), and always release, even on failure, together with `docker compose ... down -v`.
