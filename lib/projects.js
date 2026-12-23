// The Projects tab: read-only status of the clones of github.repos, plus a fetch. Status uses git through execFile (fixed argv,
// no shell, no prompts, no writes); a fetch only updates remote-tracking refs: never the working tree, never a reset or a prune
// of local branches. `run` is injectable so tests use throwaway repos or a fake.
'use strict';
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const settings = require('./settings');

const KEY_RE = /^[A-Z][A-Z0-9]+-\d+$/;
const expandHome = (p) => (p === '~' ? os.homedir() : String(p).startsWith('~/') ? path.join(os.homedir(), String(p).slice(2)) : p);
const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' };

// The shell snippet that loads the user's SSH key before a git network call: ERGON_SSH_SETUP, else the user's perma_ssh
// function when ~/.bashrc defines it (the same mechanism `ergon push` uses).
function sshSetup() {
  if (process.env.ERGON_SSH_SETUP != null && process.env.ERGON_SSH_SETUP !== '') return process.env.ERGON_SSH_SETUP;
  const bashrc = path.join(os.homedir(), '.bashrc');
  return fs.existsSync(bashrc) && /^perma_ssh\(\)/m.test(fs.readFileSync(bashrc, 'utf8')) ? 'eval "$(sed -n \'/^perma_ssh() {/,/^}/p\' ~/.bashrc)"; perma_ssh >/dev/null 2>&1' : '';
}

// git in `dir`, resolving to stdout; rejects with the error (stderr attached).
const gitRun = (args, cwd) => new Promise((resolve, reject) => {
  cp.execFile('git', ['-C', cwd, ...args], { timeout: 15000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8', shell: false, env: GIT_ENV }, (e, out, err) => { if (e) { e.stderr = String(err || ''); reject(e); } else resolve(String(out)); });
});

async function pool(items, limit, fn) {
  const out = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } }));
  return out;
}

function parsePorcelain(text) {
  const c = { total: 0, staged: 0, unstaged: 0, untracked: 0 };
  for (const l of text.split('\n')) { if (!l) continue; c.total++; if (l.startsWith('??')) c.untracked++; else { if (l[0] !== ' ') c.staged++; if (l[1] !== ' ') c.unstaged++; } }
  return c;
}
// `git worktree list --porcelain`, keeping those under <ergonHome>/work with the ticket key parsed from the path.
function parseWorktrees(text, ergonHome) {
  const base = path.join(ergonHome, 'work') + path.sep, out = [];
  for (const block of text.split('\n\n')) {
    const wt = (block.match(/^worktree (.+)$/m) || [])[1]; if (!wt || !wt.startsWith(base)) continue;
    const key = wt.slice(base.length).split(path.sep)[0];
    out.push({ path: wt, branch: ((block.match(/^branch refs\/heads\/(.+)$/m) || [])[1]) || null, key: KEY_RE.test(key) ? key : null });
  }
  return out;
}
const counts = (t) => { const [left, right] = t.trim().split(/\s+/).map(Number); return { behind: left, ahead: right }; };

// Status of one clone. Every git call that can fail is isolated, so one odd repo never breaks the others.
async function repoStatus(name, dir, { run = gitRun, ergonHome, org = 'corero-eng' } = {}) {
  const r = { name, dir, cloned: false };
  if (!fs.existsSync(dir)) return { ...r, cloneUrl: `git@github.com:${org}/${name}.git` };
  const git = async (...a) => { try { return (await run(a, dir)).replace(/\n$/, ''); } catch { return null; } };
  if ((await git('rev-parse', '--git-dir')) === null) return { ...r, cloneUrl: `git@github.com:${org}/${name}.git`, note: 'the folder exists but is not a git repository' };
  r.cloned = true;
  r.branch = await git('rev-parse', '--abbrev-ref', 'HEAD');
  const head = await git('symbolic-ref', '--short', 'refs/remotes/origin/HEAD');
  r.defaultBranch = head ? head.replace(/^origin\//, '') : 'main';
  const st = await git('status', '--porcelain'); r.dirty = st === null ? null : parsePorcelain(st);
  const ab = await git('rev-list', '--left-right', '--count', `origin/${r.defaultBranch}...HEAD`); Object.assign(r, ab ? counts(ab) : { ahead: null, behind: null });
  const up = await git('rev-parse', '--abbrev-ref', '@{upstream}');
  if (up && up !== `origin/${r.defaultBranch}`) { const u = await git('rev-list', '--left-right', '--count', `${up}...HEAD`); r.upstream = u ? { name: up, ...counts(u) } : { name: up, ahead: null, behind: null }; }
  const merged = await git('branch', '--merged', `origin/${r.defaultBranch}`, '--format=%(refname:short)');
  r.mergedLocal = merged === null ? null : merged.split('\n').filter((b) => b && b !== r.defaultBranch && b !== r.branch).length;
  const vv = await git('branch', '-vv'); r.goneLocal = vv === null ? null : vv.split('\n').filter((l) => /: gone\]/.test(l)).length;
  const common = await git('rev-parse', '--git-common-dir');
  r.lastFetch = null;
  if (common) { try { r.lastFetch = fs.statSync(path.join(path.resolve(dir, common), 'FETCH_HEAD')).mtime.toISOString(); } catch { /* never fetched */ } }
  const lc = await git('log', '-1', '--format=%h%x1f%s%x1f%cI%x1f%cr');
  if (lc) { const [sha, subject, date, relative] = lc.split('\x1f'); r.lastCommit = { sha, subject, date, relative }; }
  const wts = await git('worktree', 'list', '--porcelain'); r.worktrees = wts ? parseWorktrees(wts, ergonHome) : [];
  return r;
}

// A fetch error as one line for the tab, naming the ssh problem when that is what it is.
function fetchProblem(stderr) {
  const s = String(stderr || '');
  if (/permission denied \(publickey\)|host key verification failed|could not read from remote repository|no such identity|agent refused|communication with agent failed/i.test(s)) return 'ssh agent not available: run perma_ssh in the shell that started the dashboard';
  return (s.split('\n').find((l) => l.trim()) || 'fetch failed').trim().slice(0, 200);
}
// A git command that talks to the remote, in `dir`: https goes through the gh credential helper, ssh loads the key first (the same
// mechanism `ergon push` uses), anything else (a local path) is plain. Never prompts. Resolves { ok, out, err, agent? }; `args` are
// fixed literals from our own code. `onChild` receives the child process (so a job can kill it).
function gitNet(dir, args, { exec = cp.execFile, setup = sshSetup(), onChild } = {}) {
  const url = (() => { try { return cp.execFileSync('git', ['-C', dir, 'remote', 'get-url', 'origin'], { encoding: 'utf8', env: GIT_ENV, timeout: 15000 }).trim(); } catch { return ''; } })();
  const opts = { timeout: 60000, encoding: 'utf8', shell: false, env: GIT_ENV, maxBuffer: 8 * 1024 * 1024 };
  const isSsh = /^(git@|ssh:\/\/)/.test(url), isHttp = /^https?:\/\//.test(url);
  return new Promise((resolve) => {
    const done = (e, o, err) => resolve({ ok: !e, out: String(o || ''), err: String(err || (e && e.message) || '') });
    let child;
    if (isHttp) child = exec('git', ['-C', dir, '-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', ...args], opts, done);
    else if (isSsh && setup) child = exec('bash', ['-c', `${setup}; git -C "$1" ${args.join(' ')}`, '_', dir], opts, done);
    else if (isSsh && !process.env.SSH_AUTH_SOCK) return resolve({ ok: false, out: '', err: 'ssh agent not available: run perma_ssh in the shell that started the dashboard', agent: true });
    else child = exec('git', ['-C', dir, ...args], opts, done);
    if (onChild && child) onChild(child);
  });
}
// `git fetch --prune origin` in one clone (remote-tracking refs only).
async function fetchOne(dir, o = {}) {
  const r = await gitNet(dir, ['fetch', '--prune', 'origin'], o);
  return r.ok ? { ok: true } : { ok: false, error: r.agent ? r.err : fetchProblem(r.err) };
}

const cfgNow = () => { const v = settings.effective().values; return { repos: v.github.repos, org: v.github.org, root: v.projects.root, concurrency: v.projects.fetch_concurrency }; };

// Status of every tracked repo, cached 20 seconds (`refresh` bypasses it), one computation at a time.
function createProjects({ run = gitRun, ergonHome = process.env.ERGON_HOME || path.join(os.homedir(), '.ergon'), now = Date.now, cfg = cfgNow, fetch = fetchOne, ttlMs = 20000 } = {}) {
  let cache = null, inflight = null, fetching = null;
  const invalidate = () => { cache = null; };
  async function build() {
    const c = cfg(), root = path.resolve(expandHome(c.root));
    const repos = await pool(c.repos, c.concurrency, async (name) => {
      try { return await repoStatus(name, path.join(root, name), { run, ergonHome, org: c.org }); }
      catch (e) { return { name, dir: path.join(root, name), cloned: false, error: 'could not read this repository' }; }
    });
    return { root, fetchedAt: new Date(now()).toISOString(), repos };
  }
  function get({ refresh = false } = {}) {
    if (inflight) return inflight;
    if (!refresh && cache && now() - cache.at < ttlMs) return Promise.resolve(cache.payload);
    const p = build().then((payload) => { cache = { at: now(), payload }; return payload; }).finally(() => { inflight = null; });
    return (inflight = p);
  }
  // Fetch every cloned tracked repo, fetch_concurrency at a time, one fetch-all at a time (callers share the in-flight run).
  function fetchAll() {
    if (fetching) return fetching;
    const c = cfg(), root = path.resolve(expandHome(c.root));
    const p = pool(c.repos, c.concurrency, async (name) => {
      const dir = path.join(root, name);
      if (!fs.existsSync(path.join(dir, '.git'))) return { repo: name, ok: false, error: 'not cloned' };
      try { return { repo: name, ...(await fetch(dir)) }; } catch { return { repo: name, ok: false, error: 'fetch failed' }; }
    }).then((results) => { cache = null; return { fetchedAt: new Date(now()).toISOString(), results }; }).finally(() => { fetching = null; });
    return (fetching = p);
  }
  return { get, fetchAll, invalidate, isFetching: () => !!fetching };
}

module.exports = { gitNet, expandHome, sshSetup, parsePorcelain, parseWorktrees, repoStatus, fetchOne, fetchProblem, createProjects, gitRun };
