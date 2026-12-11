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

## Integration check (when the change alters behavior visible through the API or UI)

1. Use the repo's dev stack: `docker-compose.dev.yml` with `.env.local.docker`. The env file is gitignored, so copy it from the main checkout (`~/Projects/<repo>/.env.local.docker`) into the worktree; never commit it.
2. Read `~/Projects/core-scripts/core-local-deploy/core-local-deploy.sh` and mirror what it does, but with cwd in the worktree. Do NOT run the script against the main checkout, because it builds from `~/Projects/<corelet>` rather than the worktree.
3. Ports are fixed (UI 3001, API 9090), so take the lock first: `ergon lock acquire core-dev-stack --holder <KEY>` and always `ergon lock release core-dev-stack` plus `docker compose ... down -v` when done, pass or fail.
4. Exercise the acceptance criteria through the real API (`curl` against `/api/<corelet>/...` via auth-bff on 3009 if the stack includes the shell, otherwise directly on 9090 with the dev auth the stack documents). UI behavior: use the built-in browser or Chrome tooling if available, otherwise say the UI criterion is UNVERIFIED.
5. If Docker is unavailable or the stack cannot start for reasons outside the change, the verdict is BLOCKED, with the error.

## Verdict rules

- PASS: every applicable suite ran and passed, every acceptance criterion has evidence, integration check done or explicitly not applicable (state why).
- FAIL: any failing suite, any UNVERIFIED criterion that is testable, or a regression found.
- BLOCKED: could not run something required.
