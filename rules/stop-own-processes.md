---
title: Stop only the processes you started
summary: By pid or by the port they hold; never pkill -f broadly.
scope: tester, orchestrator
topics: tooling, security
origin: suite
---
Stop only the processes you started, by pid or by the port they hold (`ss -ltnp`). Never `pkill -f` with a broad pattern, and never stop something the user or another run started.
