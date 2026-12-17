# Test profile: CORE (GitHub, CORElets)

CORElets are tested independently, one repo at a time. A change that spans repos is tested per repo, then the contract between them is checked by reading both sides (producer and consumer) and, where feasible, by running both stacks.

## Required for PASS (all that apply to the paths changed)

Read the repo's `CLAUDE.md` and `.github/workflows/test-*.yml` first; the CI definitions are the source of truth for the commands. Typical layout is `images/<corelet>-ui` (npm), `images/<corelet>-api` (Maven wrapper), extra Go services, `charts/` (Helm), `grafana/`, `gitops/`.

| Changed path | Run (in the worktree) |
|---|---|
| `images/*-ui/**` | `npm ci` then the workflow's lint, type-check, test and build scripts (see `package.json`) |
| `images/*-api/**` | `./mvnw -B test` (add `verify` if the workflow does) |
| Go services | `go vet ./...` and `go test ./... -race` in each module touched, including `shared/` copies if both copies must stay identical (diff them) |
| `charts/**` | `helm lint charts/<name> -f charts/<name>/ci/lint-values.yaml` |
| `grafana/**` | the validate workflow's steps, including `make -C grafana generate-crs` and then `git diff --exit-code` |
| docs or config only | the validations above that cover those files; state explicitly which suites were skipped and why |

Run the suites CI would run for the touched paths even if you believe they are unaffected. Tests the plan added must exist in the diff and must have been seen failing without the change when that is cheap (revert-check via `git stash` is NOT allowed since you must not modify files; instead read the test and state why it would fail without the fix).

## Local stack (required by default)

Every change that can alter runtime behavior MUST be exercised on the real local stack before PASS: API, UI, background jobs and generators, auth or routing, and chart or gitops changes that alter runtime configuration. Unit tests and linters are necessary but never a substitute. "It is slow", "it has unit tests" and "the plan said only if cheap" are not reasons to skip.

The stack may be skipped ONLY for one of these categories, named exactly in the report (`NOT RUN: <category>`):

| Category | Meaning |
|---|---|
| `docs-only` | only documentation or comments changed |
| `ci-config-only` | only CI workflow or repo tooling files changed; no shipped artifact |
| `no-runtime-change` | a refactor, rename or formatting change you can show cannot change behavior (say why) |
| `needs-prod-only-infra` | the behavior depends on infrastructure that has no local stand-in (name it and what you checked instead) |

The planner decides `<repo>: REQUIRED` or `<repo>: NOT REQUIRED: <category>` in the plan's `## Local stack` section, and the tester may not downgrade a REQUIRED stack to a skip. The CLI refuses a PASS that has no `## Integration check` section, or that skips a stack the plan marked REQUIRED.

### Manual verification by the user

The user may check the stack criteria by hand (they log in, which a headless run cannot) and ask for that to count. The orchestrator then writes `artifacts/05-manual-verification-<repo>.md` (the user's own words verbatim, the date, which stack and commit they looked at, any scope they stated; never wider than what they said) and tells the tester. The tester skips the stack and the browser for those criteria, still runs all suites, and may report `## Integration check` first line `MANUAL: verified by the user` with a PASS. The CLI accepts `MANUAL` only when that file exists.

### Procedure

1. Read `profiles/stacks/<repo>.md` if it exists; it holds the exact recipe and the pitfalls already found. Otherwise derive it from the repo's `docker-compose.dev.yml`, `README.md` and `CLAUDE.md`, and `~/Projects/core-scripts/core-local-deploy/core-local-deploy.sh`. Always build and run from the WORKTREE, never the main checkout.
2. Gitignored env files (`.env.local.docker`, `.env.local`) are copied from the main checkout into the worktree and never committed. Do not print their values.
3. Take the lock first: `ergon lock acquire core-dev-stack --holder <KEY>`. Always release it, plus `docker compose ... down -v`, even on failure.
4. Bring up the WHOLE stack (compose services plus the host processes the repo documents), not just the component you changed. Wait for health, and read the logs for startup errors.
5. Exercise every acceptance criterion through the real interface, including the negative case (for example "unchanged input writes nothing"). For time-based behavior shorten the interval and observe at least two cycles. Capture evidence: counts, keys, metric values, log lines, response bodies. UI behavior: the built-in browser or Chrome tooling if available (a headless browser driven over the DevTools protocol works under WSL); otherwise the UI criterion is UNVERIFIED.
6. Real dependencies: use the real thing when the credentials are available locally. If a criterion needs credentials or access you do not have (a GitHub App, a cluster secret, a token), that criterion is UNVERIFIED and the verdict is BLOCKED, listing exactly what must be supplied. Never fetch secrets from a cluster or read a private key yourself; the orchestrator asks the user and passes you the approved sources.
7. Stop only the processes you started, by pid or by the port they hold (`ss -ltnp`). Never `pkill -f` with a pattern that can match your own command line, and never stop something the user started.
8. If Docker or the stack cannot start for reasons outside the change, the verdict is BLOCKED, with the error.

### What the report must contain

`## Integration check`: the first line is exactly `RUN` or `NOT RUN: <category>`. For RUN, list what was started, the evidence per acceptance criterion, what was shortened or faked, and a `### Stack notes` subsection: anything the next run needs that the recipe lacks (env vars, ordering, pitfalls). The orchestrator folds these notes into the recipe.

## Verdict rules

- PASS: every applicable suite ran and passed, every acceptance criterion has evidence, and the local stack was RUN (or skipped under one of the named categories, never for convenience).
- FAIL: any failing suite, any UNVERIFIED criterion that is testable, or a regression found.
- BLOCKED: could not run something required, including a required local stack or the credentials a criterion needs.
