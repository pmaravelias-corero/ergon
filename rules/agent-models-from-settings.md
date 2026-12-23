---
title: Spawn each sub-agent on the model the settings name
summary: Run `ergon model <agent>` before every spawn and pass it as the Agent tool's model; never pick a model yourself.
scope: orchestrator
topics: process
origin: user 2026-12-23
---
Before spawning any ergon sub-agent, run `ergon model <agent>` (for example `ergon model planner`) and pass the printed alias as the Agent tool's `model` argument; omit the argument when it prints `inherit`. The choice lives in the `models.agents` settings (`ergon models` lists them with the task and whether the user overrode it), so never choose a model on your own judgment and never edit the `model:` frontmatter of the agent files. Record what ran with `ergon start KEY <stage> [--repo R] --model <alias>` (leave `--model` off for `inherit`). Tell the user in one line when a stage is retried or when you ran an agent on a model other than the setting.
