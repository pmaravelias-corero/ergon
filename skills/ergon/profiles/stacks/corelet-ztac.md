# Local stack recipe: corelet-ztac (browser check without the shell)

Worked out on CORE-882. This is the smallest honest way to exercise a ZTAC UI page in a real browser when the full shell, BFF and Grafana are not needed: mount the real page components in a scratch vite harness and stub the API with the DevTools protocol. It does NOT exercise the shell, Module Federation, auth-bff, the API or real Grafana; say so in Stack notes, and use a full stack for criteria that need them. Never print env values.

## Prerequisites
- Headless browser: `~/.cache/ms-playwright/chromium_headless_shell-*/chrome-headless-shell-linux64/chrome-headless-shell` (Chrome for Testing). It needs system libraries; if `--version` reports a missing `.so` (it was `libgbm.so.1`), ask the user to install it themselves (`sudo apt install libgbm1`, plus others if reported). Never run sudo.
- No playwright or puppeteer package exists and none may be added to the repo. Drive the browser with Node's built-in `WebSocket` over CDP.
- Reuse `~/Projects/corelet-ztac/images/corelet-ztac-ui/node_modules` by symlink; do not touch the lockfile.

## Bring-up (all scratch files outside the worktree)
1. `git archive HEAD images/corelet-ztac-ui` into a scratch dir (and the parent commit into another to prove a fix-reverted failure).
2. Copy the files in `corelet-ztac/` here (`index.html`, `main.tsx`, `shellStub.tsx`, `vite.config.mjs`) to a `harness/` dir in the scratch area. The vite config has no federation plugin and aliases `shell/CoreletUi` to the stub; `main.tsx` mounts the real page with a theme flag for the new UI (`?newui=1`).
3. Start vite on a free port (the driver assumes 5199) and note its pid.
4. `cdp-driver.mjs`: adjust `BASE`, the profile dir (`--user-data-dir`, outside the worktree) and the `cases` (stubbed responses for `/api/ztac/grafana/dashboards`); it starts Chrome with `--remote-debugging-port --no-sandbox` as the current user, stubs requests with `Fetch.fulfillRequest`, records `Runtime.exceptionThrown` and console errors, and prints per-case JSON.
5. Stop only the vite and Chrome processes you started, by pid.

## Pitfalls
- The shell's "Unhandled application error" boundary is absent in this harness; evidence for "no crash" is zero uncaught exceptions and the root staying mounted.
- `showError` is replaced by a toast recorder; the Grafana iframe is a stubbed 200 page.
- The harness files and `cdp-driver.mjs` hard-code `/tmp/ztac-scratch` paths and port 5199; copy them there or edit the paths. The harness dir also needs a `node_modules` symlink to the main checkout's `images/corelet-ztac-ui/node_modules`.
- To prove a fix-reverted failure, copy the parent commit's page files over a `git archive` of HEAD but keep HEAD's shared files (`api/grafana.ts`, `types/grafana.ts`) when the new tests import from them.
