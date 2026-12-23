// The Projects tab: status of tracked clones using throwaway git repos in a temp dir. No network.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, spawn } = require('child_process');
const P = require('../lib/projects');

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-proj-'));
const ROOT = path.join(T, 'Projects'), ORIGINS = path.join(T, 'origins'), EHOME = path.join(T, 'ehome');
fs.mkdirSync(ROOT); fs.mkdirSync(ORIGINS); fs.mkdirSync(EHOME);
const sh = (cwd, c) => { const r = spawnSync('bash', ['-c', c], { cwd, encoding: 'utf8' }); assert.strictEqual(r.status, 0, c + r.stderr); return r.stdout.trim(); };
const ID = 'git config user.email t@t && git config user.name t';
// origin + a clone on main with one commit
function mk(name) {
  sh(ORIGINS, `git init -q --bare --initial-branch=main ${name}.git`);
  sh(ROOT, `git clone -q ${ORIGINS}/${name}.git ${name} 2>/dev/null; cd ${name} && ${ID} && echo a>a && git add a && git commit -qm "first ${name}" && git branch -M main && git push -q origin main && git symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main`);
  return path.join(ROOT, name);
}
const alpha = mk('alpha'), beta = mk('beta'), delta = mk('delta');
// beta: dirty (1 staged, 1 unstaged, 1 untracked), and behind origin by one commit after a fetch
sh(beta, 'echo s>staged && git add staged && echo m>>a && echo u>untracked');
sh(T, `git clone -q ${ORIGINS}/beta.git other && cd other && ${ID} && echo n>n && git add n && git commit -qm "newer upstream" && git push -q origin main`);
sh(beta, 'git fetch -q origin');
// delta: on a feature branch, with a merged local branch and a branch whose remote is gone, and an ergon worktree
sh(delta, `git checkout -q -b feature/x && echo x>x && git add x && git commit -qm "work x" && git push -q -u origin feature/x && git checkout -q main && git branch merged-one && git checkout -q feature/x && git push -q origin --delete feature/x && git fetch -q --prune origin && git worktree add -q -b ticket-wt ${EHOME}/work/CORE-1700/delta main`);
test.after(() => fs.rmSync(T, { recursive: true, force: true }));
const cfg = (repos) => () => ({ repos, org: 'corero-eng', root: ROOT, concurrency: 3 });

test('status of a clean clone, a dirty one that is behind, and one with a feature branch, merged and gone branches and an ergon worktree', async () => {
  const a = await P.repoStatus('alpha', alpha, { ergonHome: EHOME });
  assert.deepStrictEqual([a.cloned, a.branch, a.defaultBranch, a.dirty.total, a.ahead, a.behind, a.mergedLocal, a.goneLocal], [true, 'main', 'main', 0, 0, 0, 0, 0]);
  assert.strictEqual(a.lastCommit.subject, 'first alpha'); assert.ok(a.lastFetch === null || typeof a.lastFetch === 'string');
  const b = await P.repoStatus('beta', beta, { ergonHome: EHOME });
  assert.deepStrictEqual(b.dirty, { total: 3, staged: 1, unstaged: 1, untracked: 1 }); assert.strictEqual(b.behind, 1); assert.strictEqual(b.ahead, 0); assert.ok(b.lastFetch);
  const d = await P.repoStatus('delta', delta, { ergonHome: EHOME });
  assert.strictEqual(d.branch, 'feature/x'); assert.strictEqual(d.goneLocal, 1); assert.ok(d.mergedLocal >= 1);
  assert.deepStrictEqual(d.worktrees.map((w) => w.key), ['CORE-1700']); assert.ok(d.worktrees[0].path.startsWith(path.join(EHOME, 'work')));
});

test('a repo that is not cloned says so with a clone URL guess, and a plain folder is not a clone', async () => {
  const g = await P.repoStatus('gamma', path.join(ROOT, 'gamma'), { ergonHome: EHOME });
  assert.deepStrictEqual(g, { name: 'gamma', dir: path.join(ROOT, 'gamma'), cloned: false, cloneUrl: 'git@github.com:corero-eng/gamma.git' });
  fs.mkdirSync(path.join(ROOT, 'plain')); const p = await P.repoStatus('plain', path.join(ROOT, 'plain'), { ergonHome: EHOME }); assert.strictEqual(p.cloned, false); assert.match(p.note, /not a git repository/);
});

test('status never writes: the dirty tree, the branch and the index are untouched', async () => {
  const before = sh(beta, 'git status --porcelain; git rev-parse HEAD; git branch --show-current');
  await P.repoStatus('beta', beta, { ergonHome: EHOME }); await P.createProjects({ ergonHome: EHOME, cfg: cfg(['beta']) }).get();
  assert.strictEqual(sh(beta, 'git status --porcelain; git rev-parse HEAD; git branch --show-current'), before);
  assert.ok(!fs.existsSync(path.join(beta, '.git', 'index.lock')));
});

test('parsers: porcelain counts and ergon worktree keys', () => {
  assert.deepStrictEqual(P.parsePorcelain('M  a\n M b\nMM c\n?? d\n'), { total: 4, staged: 2, unstaged: 2, untracked: 1 });
  const wt = P.parseWorktrees(`worktree /r/alpha\nHEAD abc\nbranch refs/heads/main\n\nworktree /eh/work/CORE-5/alpha\nHEAD def\nbranch refs/heads/feature/CORE-5\n\nworktree /eh/work/loose/alpha\nHEAD 1\ndetached\n`, '/eh');
  assert.deepStrictEqual(wt, [{ path: '/eh/work/CORE-5/alpha', branch: 'feature/CORE-5', key: 'CORE-5' }, { path: '/eh/work/loose/alpha', branch: null, key: null }]);
  assert.strictEqual(P.expandHome('~/x'), path.join(os.homedir(), 'x')); assert.strictEqual(P.expandHome('/abs'), '/abs');
});

test('the payload follows settings order, isolates a failing repo, caches 20 seconds and shares one in-flight build', async () => {
  let t = 0, calls = 0;
  const run = async (args, cwd) => { calls++; if (/beta/.test(cwd)) throw new Error('boom'); return require('../lib/projects').gitRun(args, cwd); };
  const pr = P.createProjects({ run, ergonHome: EHOME, now: () => t, cfg: cfg(['delta', 'alpha', 'gamma', 'beta']) });
  const [x, y] = await Promise.all([pr.get(), pr.get()]); assert.strictEqual(x, y);
  assert.deepStrictEqual(x.repos.map((r) => r.name), ['delta', 'alpha', 'gamma', 'beta']); assert.strictEqual(x.root, ROOT);
  assert.strictEqual(x.repos[2].cloned, false); assert.strictEqual(x.repos[3].cloned, false);   // beta: every git call failed, so it is not reported as a clone
  const n = calls; t = 19000; assert.strictEqual(await pr.get(), x); assert.strictEqual(calls, n); t = 21000; assert.notStrictEqual(await pr.get(), x);
  assert.notStrictEqual(await pr.get({ refresh: true }), x);
});

test('fetch-all fetches remote-tracking refs only, with bounded concurrency, one at a time, and reports each repo', async () => {
  sh(T, `cd other && echo m2>m2 && git add m2 && git commit -qm "again" && git push -q origin main`);   // beta's origin moves again
  const dirtyBefore = sh(beta, 'git status --porcelain; git rev-parse HEAD');
  const pr = P.createProjects({ ergonHome: EHOME, cfg: cfg(['alpha', 'beta', 'gamma']) });
  const [r1, r2] = [pr.fetchAll(), pr.fetchAll()]; assert.strictEqual(r1, r2);
  const res = (await r1).results; assert.deepStrictEqual(res.map((x) => [x.repo, x.ok]), [['alpha', true], ['beta', true], ['gamma', false]]); assert.strictEqual(res[2].error, 'not cloned');
  assert.strictEqual(sh(beta, 'git status --porcelain; git rev-parse HEAD'), dirtyBefore, 'working tree and HEAD untouched');
  assert.strictEqual((await pr.get({ refresh: true })).repos[1].behind, 2);
  let live = 0, peak = 0;
  const slow = P.createProjects({ ergonHome: EHOME, cfg: () => ({ repos: ['a', 'b', 'c', 'd', 'e', 'f'].map((n) => { fs.mkdirSync(path.join(T, 'fake', n, '.git'), { recursive: true }); return n; }), org: 'o', root: path.join(T, 'fake'), concurrency: 2 }), fetch: async () => { live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 10)); live--; return { ok: true }; } });
  await slow.fetchAll(); assert.strictEqual(peak, 2);
});

test('ssh problems become one clear message and ssh fetch never runs without a key setup or agent', async () => {
  assert.match(P.fetchProblem('git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.'), /ssh agent not available: run perma_ssh/);
  assert.strictEqual(P.fetchProblem('fatal: unable to access: Could not resolve host'), 'fatal: unable to access: Could not resolve host');
  const d = fs.mkdtempSync(path.join(T, 'sshrepo-')); sh(d, `git init -q && git remote add origin git@github.com:o/r.git`);
  const was = process.env.SSH_AUTH_SOCK; delete process.env.SSH_AUTH_SOCK;
  try { assert.deepStrictEqual(await P.fetchOne(d, { setup: '', exec: () => { throw new Error('must not run'); } }), { ok: false, error: 'ssh agent not available: run perma_ssh in the shell that started the dashboard' }); }
  finally { if (was !== undefined) process.env.SSH_AUTH_SOCK = was; }
  const seen = []; await P.fetchOne(d, { setup: 'true', exec: (cmd, args, o, cb) => { seen.push([cmd, args, o]); cb(null, '', ''); } });
  assert.strictEqual(seen[0][0], 'bash'); assert.ok(seen[0][1][1].startsWith('true; git -C "$1" fetch --prune origin')); assert.strictEqual(seen[0][1][3], d); assert.strictEqual(seen[0][2].shell, false); assert.strictEqual(seen[0][2].env.GIT_TERMINAL_PROMPT, '0');
});

test('endpoints: GET lists the tracked clones; POST fetch needs the same origin and JSON guard as the other POSTs', async () => {
  const home = fs.mkdtempSync(path.join(T, 'srvhome-')), settings = path.join(home, 'settings.json');
  fs.writeFileSync(settings, JSON.stringify({ github: { repos: ['alpha', 'gamma'] }, projects: { root: ROOT } }));
  const port = 3956, base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'dashboard', 'server.js')], { env: { ...process.env, ERGON_HOME: home, ERGON_SETTINGS_FILE: settings, PORT: String(port), ERGON_PR_POLL_SEC: '0', ERGON_ARCHIVE_DAYS: '0' }, stdio: 'ignore' });
  try {
    let up = false; for (let i = 0; i < 60 && !up; i++) { try { await fetch(base + '/api/projects'); up = true; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    assert.ok(up);
    const j = await (await fetch(base + '/api/projects?refresh=1')).json();
    assert.strictEqual(j.root, ROOT); assert.deepStrictEqual(j.repos.map((r) => [r.name, r.cloned]), [['alpha', true], ['gamma', false]]);
    assert.ok(!JSON.stringify(j).includes('PATH'));
    const post = (headers, body = '{"ignored":1}') => fetch(base + '/api/projects/fetch', { method: 'POST', headers, body });
    assert.strictEqual((await post({ 'Content-Type': 'application/json', Origin: 'http://evil.example' })).status, 403);
    assert.strictEqual((await post({ 'Content-Type': 'text/plain' })).status, 415);
    const ok = await post({ 'Content-Type': 'application/json' }); assert.strictEqual(ok.status, 200);
    assert.deepStrictEqual((await ok.json()).results.map((x) => [x.repo, x.ok]), [['alpha', true], ['gamma', false]]);
  } finally { child.kill(); }
});
