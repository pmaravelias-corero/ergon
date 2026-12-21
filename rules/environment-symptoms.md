---
title: A one-environment symptom is a symptom until shown otherwise
summary: Find the cause, check every environment, fix it consistently.
scope: planner, scout
topics: process, deployment
origin: user 2026-12-21
---
When the ticket reports a problem seen in one environment, cluster or tenant, treat it as a symptom until you have shown otherwise. Find the cause, check whether it holds in every environment (compare each overlay, deployment and route definition and cite files), weigh every alternative the ticket lists including the ones you reject, and fix the cause consistently instead of patching the environment where it was seen. Pointers in the ticket (file paths, which overlay holds something, what is deployed) are claims to verify against `origin/main`, not facts.
