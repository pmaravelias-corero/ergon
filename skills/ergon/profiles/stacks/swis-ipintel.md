# Local stack recipe: swis-ipintel

Worked out on CORE-1482. Run everything from the WORKTREE. Never print env values.

## Prerequisites
- `corelet-shell` must be a sibling of the worktree directory (the compose file mounts `../corelet-shell/...`). Symlink `~/Projects/corelet-shell` next to the worktree and remove the symlink afterwards (`rm`, not `rm -r`).
- Copy `.env.local.docker` from `~/Projects/swis-ipintel/` into the worktree (gitignored). The generator's own `.env.local` (S3 bucket, MinIO keys, endpoint) lives in `~/Projects/swis-ipintel/images/swis-ipintel-plus-generator/`; source it from there rather than copying it.
- Ports that must be free: 2379, 3000, 3001, 8080, 8123, 9000, 9001, 9090, 9100, 9191. Take `ergon lock acquire core-dev-stack`.

## Bring-up
1. `docker compose -f docker-compose.dev.yml up -d` (etcd, MinIO plus bucket init, ClickHouse plus schema, shell API, shell UI). Wait until etcd, minio, clickhouse and shell-api are healthy.
2. Generator (host process): `cd images/swis-ipintel-plus-generator`, then export from `.env.local` plus `AUTHENTIK_ISSUER` (taken from `.env.local.docker`) and `SCHEDULE_INTERVAL=1m` to see cycles quickly, then `./run-local.sh`. Health: `GET :8080/health`. It fails fast with "AUTHENTIK_ISSUER ... is required" if that is missing. Metrics: `GET :8080/metrics`.
3. API (host process): `cd images/swis-ipintel-plus-api`, export `MICRONAUT_ENVIRONMENTS=dev` (without it the API binds :8080 and collides with the generator), `S3_BUCKET=ipintelplus`, `ETCD_URL`, `GENERATOR_URL`, `AUTHENTIK`, `AUTHENTIK_ISSUER`, `AUTHENTIK_JWKS_URL` (values from `.env.local.docker`), then `./mvnw mn:run --batch-mode`. It starts in about 2 s after compiling. `/health` returns 200 only when `AUTHENTIK_ISSUER` is set; business endpoints return 401 without a session, which is expected.
4. UI (host process): `cd images/corelet-ipintel-plus-ui && npm run dev` (reuse the main checkout's `node_modules` by symlink). Served on :3001, and through the shell at `http://dev.core-ui.local:3000`. That host name needs a hosts entry; on WSL the Windows hosts file already has it, so open it in the Windows browser. The UI sits behind Authentik login, so UI criteria are UNVERIFIED unless the user logs in.

## Where to look
- etcd: `docker exec swis-ipintel-etcd-1 /usr/local/bin/etcdctl --endpoints=http://localhost:2379 get --prefix /ipintel-plus/corero-global/<groups|metadata> --keys-only`. Run history is under `metadata/ipintelplus/<timestamp>`, group records (with `updatedOn`) under `groups/`.
- Metrics worth checking: `ipintel_generator_runs_total{result}`, `ipintel_generator_github_sync_errors_total`.
- Generator log lines: "Starting pipeline run", "No change detected since last run ... skipping upload", "Pipeline complete: N entries uploaded".

## Real GitHub feed (group `poc-trt-feed`)
Without GitHub App credentials the generator skips github sources ("GitHub App not configured") and that group is excluded. Any criterion about GitHub feeds is then UNVERIFIED and the verdict is BLOCKED. Needs `GITHUB_APP_ID`, `GITHUB_APP_INSTALLATION_ID`, `GITHUB_APP_PRIVATE_KEY_FILE`, `GITHUB_FEED_REPO` (`corero-eng/poc-trt-feed`). The orchestrator obtains the approved sources from the user (the IDs are in the `swis-ipintel-plus-generator-github` secret in a dev cluster, the private key is a file the user points to). The tester never reads the key or pulls secrets itself.

## Pitfalls
- A stale local etcd user group can log "all sources unavailable" for an empty group; harmless.
- Stop host processes by the pid or the port they hold (`ss -ltnp | grep :8080`). `pkill -f <pattern>` can match your own shell.
- Teardown: stop the three host processes, `docker compose -f docker-compose.dev.yml down -v`, remove the copied env file and the `corelet-shell` symlink, `ergon lock release core-dev-stack`.
