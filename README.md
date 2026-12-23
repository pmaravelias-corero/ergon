# ergon

Jira ticket to merged PR, orchestrated by a master agent that spawns one isolated sub-agent per stage.

```
intake > analyze > locate > plan > [plan gate] > implement > test > pr > feedback > resolve > verify
 (master)  analyst   scout   planner  you/dashboard  implementer tester  pr-opener pr-handler (master)  (master + you)
```

Each stage reads artifacts from `~/.ergon/runs/<KEY>/artifacts/` and writes exactly one back
(`00-ticket.md` ... `09-verify.md`). `bin/ergon` is the only writer of `state.json` and validates each
artifact's required sections, so every stage is restartable and independent.

## Use

```bash
./install.sh            # symlinks skill, agents and `ergon` into ~/.claude and ~/.local/bin; restart Claude Code
ergon dashboard            # http://localhost:3040 (also auto-started by the skill)
ergon pr KEY REPO URL N --followup --note "why"   # record a follow-up PR on an existing (even finished) run
ergon followups KEY --refresh   # list follow-up PRs and refresh their state from GitHub
ergon archive KEY            # pack a finished run's files into archive.tar.gz (state.json stays); --older-than DAYS [--dry-run] sweeps
ergon unarchive KEY          # restore an archived run
ergon open                 # start the dashboard if needed (detached) and open it in the browser
ergon open KEY             # open the run's worktrees in VS Code (one window, one root per repo); --repo R, --editor CMD, --print
ergon round KEY --note "why"   # start a second phase on a ticket: archive the round's artifacts, reset PRs, worktrees and stages from locate on
ergon set KEY branch.REPO=NAME  # per-repo branch (branch=NAME stays the default)
ergon push KEY REPO        # push a ticket branch: right credentials per remote, never forced, never the default branch, tested-SHA gate
# Windows (WSL): install.sh creates an "Ergon" shortcut on the Desktop; double-click it to start the dashboard and open it
/ergon CORE-1234    # in Claude Code; re-run the same command to resume
```

## Guarantees enforced in code (`ergon start`), not just in prompts

| Rule | Enforced by |
|---|---|
| No implementation before the plan is approved | `ergon start implement` checks the plan gate |
| No PR unless the tester returned PASS for every repo, on the exact commit that will be pushed | `ergon start pr` checks verdict and HEAD vs tested SHA |
| No Jira resolve before all PRs are merged | `ergon start resolve` checks `meta.merged` (set by `ergon watch`) |
| Artifacts are well formed and stay inside the run dir | `ergon done` |
| No finished run before every deployment tier is verified or not applicable | `ergon done verify` checks `meta.tiers` (`ergon tier`) |
| Fixed-port dev stacks are not used concurrently | `ergon lock` |

The orchestrator never merges, force-pushes, or clones outside `~/Projects` without asking.
Work happens in worktrees under `~/.ergon/work/<KEY>/<repo>`; your checkouts are not touched.

## Dashboard: real-time and Jira

- Desktop toasts come from the session, not the dashboard: `ergon watch` sends one when a merge, new review activity or a failing check wakes the session, and `ergon notify KEY "..."` when it needs you (a gate, the Root Cause). Each toast opens the run in the dashboard (a Windows toast on WSL, `osascript` on macOS, `notify-send` on Linux). `ERGON_NOTIFY=0` turns them off.
- Tabs: Home, Runs, Rules, **Projects**, **Configuration** (read-only settings) and **Github** (`#/github`, `lib/github.js`). Github is the old core-dev-hub PR page, read-only: PRs to review (plus the ones you already reviewed that are still open), your open PRs with CI check status, and Dependabot bumps grouped by repo. The server runs `gh` with fixed arguments (no token in the browser, so it needs `gh auth login`), caches 60 seconds, and the page fetches on entry, on Refresh and every 5 minutes. Links only: it never merges, approves or comments. The Token button (a key icon next to Refresh) saves an optional personal access token (classic `ghp_`, fine-grained `github_pat_`, with repo read access, and read:org for org PRs). It is checked against GitHub, stored server-side in the user config (`~/.ergon/config/github-token`, 0600), used for every `gh` call through the `GH_TOKEN` environment variable (never argv), and never sent back to the browser, logged or archived; Remove (or deleting that file) goes back to the machine's `gh` login.
- Two pages. **Home** (`#/`) explains how to start a task from Claude Code (nothing is started from the dashboard) and lists only what is in progress: unfinished runs, plus finished runs with an open follow-up PR, each with its stage, PRs and anything that needs you. **Runs** (`#/runs/KEY`) is the full detail of one run, with chips for in-progress runs and a History dropdown for finished ones.
- Archiving: finished (`done`) runs with no open follow-up PR can be archived. `ergon archive KEY` (or the Archive button on the run page) packs everything but `state.json` into `<run>/archive.tar.gz` and deletes the originals; the run stays in the list and the page says whether it was archived manually or automatically after N days. An archived run is read-only until `ergon unarchive KEY` (or the Unarchive button) restores it. The dashboard server archives runs not updated for `ERGON_ARCHIVE_DAYS` days (default 30, `0` disables) shortly after start and every 6 hours. Worktrees are separate and are removed at resolve.
- The dashboard server polls GitHub through `gh` every 30 seconds (`ERGON_PR_POLL_SEC`, `0` disables) for each open PR of an unfinished run and shows review state, check results and conflicts on the PR chips. It caches that in `<run>/prstatus.json` for display only: the dashboard never writes state. The session records merges and refreshes follow-up PRs (`ergon watch`, `ergon followups KEY --refresh`).

- AWS SSO: the header has an "AWS SSO login" button (`lib/sso.js`). It runs `aws sso login --no-browser` (fixed command, no profile argument, no shell, 5 minute limit, one at a time), shows the sign-in link and code, then "Signed in". It never reads credentials.
- Live updates over server-sent events (file watcher), with a slow poll as fallback. Header shows live/reconnecting.
- Sub-agents report milestones with `ergon progress KEY <stage> [--repo R] [--pct N] "msg"`; the dashboard shows them on running stages.
- `state.json` writes are serialized by a lock (`lib/lock.js`), so parallel per-repo agents and the dashboard cannot lose updates.
- Jira status is pushed by the orchestrator (`ergon jira`). Optional, read-only auto poller: set `JIRA_BASE_URL` (https),
  `JIRA_EMAIL`, `JIRA_API_TOKEN` in the environment of `ergon dashboard`. It tracks status changes, new comments, and
  summary/description edits since the first sync (baseline = first poll), and the dashboard and orchestrator flag stale requirements.

## Configuration (user config)

Per-machine secrets live in `~/.ergon/config/` (`$ERGON_HOME/config`), created on demand with mode 0700; files in it are 0600 and written atomically (`lib/config.js` is the only code that touches it). It holds `github-token` (the optional token for the dashboard's Github tab). Settings are not there: see below. It is outside every run directory, so archiving never packs it, and nothing in it is ever committed, logged or sent to the browser. Not to be confused with the repo's own `config/profiles.json`, which is committed.

### Settings

Behaviour that can be a value is a setting. `config/defaults.json` (committed) holds every setting with its shipped value and a short description per group; your own `config/settings.json` (next to it, gitignored, never committed; `ERGON_SETTINGS_FILE` points elsewhere) overrides only the keys you set (objects merge key by key, lists and scalars are replaced). Unknown keys, wrong types, out-of-range values and invalid JSON are ignored (the default is used) and reported as issues; keys named like token, secret or password are refused, since secrets never live in settings. A change is picked up without a restart. Groups: `github` (org; `repos`, which is both the Dependabot scope and the only set of repos Ergon may work on;  badge and age thresholds, cache TTL, check concurrency, auto-refresh, page sizes, per-section enabled and title), `verify.tiers` (what `ergon tier` and `ergon done verify` use), `projects` (where the clones live, fetch concurrency, stale-fetch hours), `local_stack.skip_categories`, and `dashboard` (poll and re-render seconds). The search queries and the rules stay in code. The **Configuration** tab (`#/config`) shows all of it read-only: file locations, every setting with whether it comes from the default or from you, the issues, and which secrets are set (names only, never values).

### Agent models

Which model each sub-agent runs on is the `models` setting: `models.agents` maps `analyst`, `scout`, `planner`, `implementer`, `tester`, `pr-opener` and `pr-handler` to `inherit` (the session's model), `fable`, `opus`, `sonnet` or `haiku`; an invalid value is reported as an issue and the default used. Shipped: planner on opus (a planning mistake multiplies), pr-opener on haiku (a mechanical, templated step), the rest on sonnet. `models.tasks` is display text. The `/ergon` session reads it with `ergon model <agent>` (also `ergon-planner`; prints the alias) and passes it as the Agent tool's `model`, as the rule `agent-models-from-settings` says; `ergon models` lists every agent with its model, task and whether you overrode it. `ergon start KEY <stage> [--repo R] --model <alias>` records what ran (validated, optional): the Runs page shows it as a small chip per stage and per repo, and the Configuration tab has an "Agent models" card. The `model:` frontmatter of `agents/*.md` is not used, so the setting is the single source of truth. No automatic escalation on failure.

### Projects tab

`#/projects` is a read-only view of the clones of `github.repos` (under `projects.root`, default `~/Projects`): branch (amber when off the default branch), changes (staged, unstaged, untracked), behind and ahead of `origin/<default>` and of the branch upstream, local branches already merged or whose remote is gone, last fetch (amber beyond `projects.stale_fetch_hours`), last commit, and which Ergon runs hold a worktree of the repo (links to the run). A repo that is not cloned shows the clone URL as text only. `GET /api/projects` (`?refresh=1`) serves it, cached for 20 seconds; `POST /api/projects/fetch` (same origin and JSON guard as the other POSTs, body ignored) runs `git fetch --prune origin` in every cloned tracked repo, `projects.fetch_concurrency` at a time and one fetch-all at a time. A fetch only updates remote-tracking refs: it never touches a working tree, never resets and never deletes a local branch (Sync all, below, is the button that resets). Fetching over ssh loads the key the way `ergon push` does (`ERGON_SSH_SETUP`, else your `perma_ssh`); without one it reports "ssh agent not available" per repo instead of prompting.

#### Sync all

`Sync all` next to `Fetch all` does what `core-sync-projects` does, for the tracked repos only (the list is read from the settings when the job starts; the client never names a repo). A confirm dialog comes first, then a live log (terminal look, `Copy log`, `Cancel sync`, `Close` when finished). Per repo, in settings order:

1. Skip with a warning if the directory is missing or is not a git repository.
2. Note whether tracked files have uncommitted changes (untracked files do not count) and find the default branch (`git remote show origin`, then `origin/HEAD`, then `main`).
3. `git fetch --prune` (https through the `gh` credential helper, ssh through the same key loading as Fetch all). A fetch failure marks the repo Failed and the sync goes on with the next one.
4. Dirty tree: the page asks **Stash and re-apply** (`git stash push -m "update-projects auto-stash"`, popped after the reset), **Discard changes and continue** (the script's "Continue": the reset drops them) or **Skip this repo**.
5. Extra safety over the script: if the local default branch has commits that are not on `origin/<default>`, the page lists them and asks **Reset anyway** or **Skip this repo**.
6. `git checkout <default>` and `git reset --hard origin/<default>`.
7. `git remote prune origin`, delete local branches merged into HEAD (`git branch -d`, never `main`, `master`, `develop`, `dev`) and branches whose upstream is gone (`git branch -D`). A branch checked out in a worktree is refused by git and shown as a warning, never forced.
8. A summary like the script's: OK, Skipped and Failed with counts and names. A repo you skip counts as Skipped; cancelling is not a failure and marks the remaining repos Skipped. A question left unanswered for 10 minutes (`ERGON_SYNC_PROMPT_SEC`) is a Skip.

Endpoints (same origin check and JSON requirement as `POST /api/gate`): `POST /api/projects/sync` needs `{"confirm":"sync"}` and returns `{id}`; `GET /api/projects/sync?since=N` returns `{id, state: idle|running|waiting|done|cancelled, lines, total, prompt, summary}`; `POST /api/projects/sync/answer` takes `{id, key}`; `POST /api/projects/sync/cancel` takes `{id}`. One job at a time (409 otherwise), and it excludes Fetch all in both directions. The log stays in the server's memory (last 5000 lines) until the next run, is never written to disk and holds only git's own output; after a page reload the page reattaches to the job and shows its log.

### Tracked repos

`github.repos` is the one list of repos Ergon may work on (rule `work-only-in-tracked-repos`; anything else you have cloned in `~/Projects` is left alone). The CLI enforces it: `ergon set` (`repos=`, `worktree.R=`, `branch.R=`), `ergon start implement|test|pr --repo R`, `ergon push` and `ergon pr` (also `--followup`) refuse an untracked repo with exit code 3 and name the allowed repos. Reads (`show`, `list`, `followups`, `watch`, `watch-pr`) are never refused, and `set`/`start` on a finished run are not either, so history stays readable. A user override of `github.repos` replaces the whole list.

## Rules (`rules/`)

Every standing rule is one file in `rules/` with a title, a one-line summary, the full description, a scope (the orchestrator, one or more agents, `all`, or `cli` for gates the CLI enforces), topics and an origin (`suite`, or `user <date>` for your own decisions). `ergon rules sync` writes the rules into `skills/ergon/SKILL.md` and `agents/*.md` between `<!-- rules:begin NAME -->` markers, so the agents still read plain files and the text lives in one place.

```
ergon rules list | show ID      browse
ergon rules new ID              scaffold a rule file (then fill it in)
ergon rules sync                regenerate the blocks;  ergon rules check  fails if they are out of date
```

The dashboard's Rules tab shows title and summary compactly with the full text on expand, checks that each CLI gate still exists in `bin/ergon` and that rules only name commands, agents and files that exist, and lists the prose that is not in the registry yet. Edit the files, never the generated blocks.

## Profiles (`config/profiles.json`, `skills/ergon/profiles/`)

- `core`: GitHub (`corero-eng`), tested per CORElet (npm, Maven, Go, Helm, optional docker-compose integration).
- `ssp`: Bitbucket plus KVM host. NOT CONFIGURED: its tester returns BLOCKED, so no SSP PR can be opened until
  `profiles/ssp.md` and the Bitbucket adapter (`ergon watch-pr`, `ergon-pr-opener`) are filled in.

## Known limits

- PR watching and PR creation are GitHub only for now.
- The Jira project key for SSP is assumed to be `SSP`.
- `ergon watch-pr` was syntax-checked but not yet run against a live PR; the first real run is the real test.

## Tests

`node --test tests/*.test.js` runs the CLI gates (plan and test gates, the local-stack rule, follow-up PRs, push refusals) in a scratch `ERGON_HOME`. No network and no real remotes.
