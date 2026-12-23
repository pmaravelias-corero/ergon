// Sync all: the core (lib/sync.js) against throwaway git repos (a bare origin plus clones in a temp dir). Never touches ~/Projects.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const S = require('../lib/sync');

const T = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-sync-'));
const ROOT = path.join(T, 'Projects'), ORIGINS = path.join(T, 'origins');
fs.mkdirSync(ROOT); fs.mkdirSync(ORIGINS);
test.after(() => fs.rmSync(T, { recursive: true, force: true }));
const sh = (cwd, c) => { const r = spawnSync('bash', ['-c', c], { cwd, encoding: 'utf8' }); assert.strictEqual(r.status, 0, c + r.stderr); return r.stdout.trim(); };
const ID = 'git config user.email t@t && git config user.name t';
let n = 0;
// a repo "rN" with origin, one commit on main; origin then gets a second commit (clone is behind after a fetch it does itself)
function mk() {
  const name = `r${++n}`;
  sh(ORIGINS, `git init -q --bare --initial-branch=main ${name}.git`);
  sh(ROOT, `git clone -q ${ORIGINS}/${name}.git ${name} 2>/dev/null; cd ${name} && ${ID} && echo a>a && git add a && git commit -qm first && git branch -M main && git push -q origin main && git symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main`);
  sh(T, `rm -rf up${name} && git clone -q ${ORIGINS}/${name}.git up${name} && cd up${name} && ${ID} && echo b>b && git add b && git commit -qm second && git push -q origin main`);
  return { name, dir: path.join(ROOT, name) };
}
const head = (dir) => sh(dir, 'git rev-parse HEAD');
const originHead = (name) => sh(ORIGINS, `git --git-dir=${name}.git rev-parse main`);
async function sync(repos, answers = {}, extra = {}) {
  const lines = [], asked = [];
  const res = await S.runSync({
    repos, git: S.makeGit(), emit: (l) => lines.push(l), promptTimeoutMs: extra.promptTimeoutMs || 5000, isCancelled: extra.isCancelled,
    prompt: async (repo, q, options) => { asked.push({ repo, q, options: options.map((o) => o.key) }); return answers[repo] || 'skip'; },
  });
  return { res, lines, asked, text: lines.map((l) => l.text).join('\n') };
}

test('a clean clone behind origin is moved to origin/main, with no questions', async () => {
  const r = mk();
  const o = await sync([r]);
  assert.deepStrictEqual(o.res.ok, [r.name]); assert.strictEqual(o.asked.length, 0);
  assert.strictEqual(head(r.dir), originHead(r.name));
  assert.match(o.text, /── Summary/); assert.match(o.text, /✔ OK +: 1 \(r\d+\)/);
});

test('on a feature branch: ends on main, the feature branch is kept', async () => {
  const r = mk();
  sh(r.dir, 'git checkout -q -b feature/x && echo x>x && git add x && git commit -qm x');
  const o = await sync([r]);
  assert.deepStrictEqual(o.res.ok, [r.name]);
  assert.strictEqual(sh(r.dir, 'git rev-parse --abbrev-ref HEAD'), 'main');
  assert.match(sh(r.dir, 'git branch'), /feature\/x/);
});

test('dirty: stash re-applies the changes after the reset; discard drops them; skip leaves the repo alone', async () => {
  const a = mk(); sh(a.dir, 'echo mine>>a');
  const o1 = await sync([a], { [a.name]: 'stash' });
  assert.deepStrictEqual(o1.res.ok, [a.name]); assert.deepStrictEqual(o1.asked[0].options, ['stash', 'discard', 'skip']);
  assert.strictEqual(head(a.dir), originHead(a.name)); assert.match(fs.readFileSync(path.join(a.dir, 'a'), 'utf8'), /mine/);
  assert.strictEqual(sh(a.dir, 'git stash list'), '');

  const b = mk(); sh(b.dir, 'echo mine>>a');
  const o2 = await sync([b], { [b.name]: 'discard' });
  assert.deepStrictEqual(o2.res.ok, [b.name]); assert.doesNotMatch(fs.readFileSync(path.join(b.dir, 'a'), 'utf8'), /mine/);

  const c = mk(); sh(c.dir, 'echo mine>>a'); const before = head(c.dir);
  const o3 = await sync([c], { [c.name]: 'skip' });
  assert.deepStrictEqual(o3.res.skipped, [c.name]); assert.strictEqual(head(c.dir), before); assert.match(fs.readFileSync(path.join(c.dir, 'a'), 'utf8'), /mine/);
  assert.match(o3.text, /⚠ Skipped +: 1/);
});

test('untracked files do not count as uncommitted changes', async () => {
  const r = mk(); sh(r.dir, 'echo u>untracked');
  const o = await sync([r]);
  assert.strictEqual(o.asked.length, 0); assert.deepStrictEqual(o.res.ok, [r.name]); assert.ok(fs.existsSync(path.join(r.dir, 'untracked')));
});

test('unpushed commits on the default branch: skip keeps them, reset anyway drops them', async () => {
  const a = mk(); sh(a.dir, 'echo l>l && git add l && git commit -qm local-one'); const mine = head(a.dir);
  const o1 = await sync([a], { [a.name]: 'skip' });
  assert.deepStrictEqual(o1.res.skipped, [a.name]); assert.strictEqual(head(a.dir), mine);
  assert.deepStrictEqual(o1.asked[0].options, ['reset', 'skip']); assert.match(o1.text, /1 local commit .*local-one|local-one/);
  const o2 = await sync([a], { [a.name]: 'reset' });
  assert.deepStrictEqual(o2.res.ok, [a.name]); assert.strictEqual(head(a.dir), originHead(a.name));
});

test('prunes merged and gone branches, protects main/develop, warns about a branch in a worktree', async () => {
  const r = mk();
  sh(r.dir, `git branch merged-one && git branch develop && git checkout -q -b gone-one && echo g>g && git add g && git commit -qm g && git push -q -u origin gone-one && git checkout -q main && git push -q origin --delete gone-one && git branch merged-wt && git worktree add -q ${T}/wt-${r.name} merged-wt`);
  const o = await sync([r]);
  assert.deepStrictEqual(o.res.ok, [r.name]);
  const branches = sh(r.dir, 'git branch');
  assert.doesNotMatch(branches, /merged-one/); assert.doesNotMatch(branches, /gone-one/);
  assert.match(branches, /develop/); assert.match(branches, /merged-wt/);
  assert.match(o.text, /could not delete merged-wt/);
});

test('a repo that is not cloned is skipped with the script wording; a broken origin fails and the sync continues', async () => {
  const bad = mk(); sh(bad.dir, `git remote set-url origin ${T}/nowhere.git`);
  const good = mk();
  const o = await sync([{ name: 'missing', dir: path.join(ROOT, 'missing') }, bad, good]);
  assert.deepStrictEqual(o.res.skipped, ['missing']); assert.deepStrictEqual(o.res.failed, [bad.name]); assert.deepStrictEqual(o.res.ok, [good.name]);
  assert.match(o.text, /Directory not found, skipping/); assert.match(o.text, /✘ Failed +: 1/);
  assert.strictEqual(head(good.dir), originHead(good.name));
});

test('cancel stops before the next repo and marks the rest Skipped; an unanswered prompt times out to Skip', async () => {
  const a = mk(), b = mk(); let calls = 0;
  const o = await sync([a, b], {}, { isCancelled: () => ++calls > 2 });
  assert.strictEqual(o.res.cancelled, true); assert.deepStrictEqual(o.res.skipped, [b.name]); assert.deepStrictEqual(o.res.ok, [a.name]);

  const c = mk(); sh(c.dir, 'echo m>>a');
  const lines = [];
  const res = await S.runSync({ repos: [c], git: S.makeGit(), emit: (l) => lines.push(l), prompt: () => new Promise(() => {}), promptTimeoutMs: 50 });
  assert.deepStrictEqual(res.skipped, [c.name]); assert.ok(lines.some((l) => /No answer in time/.test(l.text)));
});

test('createJob: prompt, answer with a bad key refused, cancel while waiting', async () => {
  const c = mk(); sh(c.dir, 'echo m>>a');
  const job = S.createJob({ repos: [c], promptTimeoutMs: 5000 });
  for (let i = 0; i < 100 && job.state !== 'waiting'; i++) await new Promise((r) => setTimeout(r, 50));
  assert.strictEqual(job.state, 'waiting'); assert.strictEqual(job.prompt.repo, c.name);
  assert.strictEqual(job.answer('nope'), false); assert.strictEqual(job.state, 'waiting');
  assert.strictEqual(job.cancel(), true); await job.run;
  assert.strictEqual(job.state, 'cancelled'); assert.deepStrictEqual(job.summary.skipped, [c.name]); assert.ok(job.finishedAt);
});

test('endpoints: confirm required, guards, one job at a time, Fetch all excluded while running, answers by id, repos only from settings', async () => {
  const { spawn } = require('child_process');
  const dirty = mk(); sh(dirty.dir, 'echo m>>a');
  const home = fs.mkdtempSync(path.join(T, 'srvhome-')), settings = path.join(home, 'settings.json');
  fs.writeFileSync(settings, JSON.stringify({ github: { repos: [dirty.name, 'gone-missing'] }, projects: { root: ROOT } }));
  const port = 3957, base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'dashboard', 'server.js')], { env: { ...process.env, ERGON_HOME: home, ERGON_SETTINGS_FILE: settings, PORT: String(port), ERGON_PR_POLL_SEC: '0', ERGON_ARCHIVE_DAYS: '0', ERGON_TEST_SECRET: 'sekret-value-123' }, stdio: 'ignore' });
  const J = { 'Content-Type': 'application/json' };
  const post = (p, body, headers = J) => fetch(base + p, { method: 'POST', headers, body: JSON.stringify(body) });
  const get = async (q = '') => (await fetch(base + '/api/projects/sync' + q)).json();
  const until = async (f) => { for (let i = 0; i < 100; i++) { const s = await get(); if (f(s)) return s; await new Promise((r) => setTimeout(r, 100)); } throw new Error('timeout'); };
  try {
    let up = false; for (let i = 0; i < 60 && !up; i++) { try { await fetch(base + '/api/projects'); up = true; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    assert.ok(up);
    assert.strictEqual((await get()).state, 'idle');
    assert.strictEqual((await post('/api/projects/sync', { confirm: 'sync' }, { 'Content-Type': 'application/json', Origin: 'http://evil.example' })).status, 403);
    assert.strictEqual((await post('/api/projects/sync', { confirm: 'sync' }, { 'Content-Type': 'text/plain' })).status, 415);
    assert.strictEqual((await post('/api/projects/sync', {})).status, 400);
    assert.strictEqual((await post('/api/projects/sync', { confirm: 'sync', repos: ['/etc'] })).status, 200); // extra fields are ignored
    const w = await until((s) => s.state === 'waiting');
    assert.strictEqual(w.prompt.repo, dirty.name); assert.deepStrictEqual(w.prompt.options.map((o) => o.key), ['stash', 'discard', 'skip']);
    assert.strictEqual((await post('/api/projects/sync', { confirm: 'sync' })).status, 409);
    assert.strictEqual((await post('/api/projects/fetch', {})).status, 409);
    assert.strictEqual((await post('/api/projects/sync/answer', { id: 'wrong', key: 'skip' })).status, 400);
    assert.strictEqual((await post('/api/projects/sync/answer', { id: w.id, key: 'rm-rf' })).status, 409);
    assert.strictEqual((await post('/api/projects/sync/answer', { id: w.id, key: 'discard' })).status, 200);
    const d = await until((s) => s.state === 'done');
    assert.deepStrictEqual(d.summary, { ok: [dirty.name], skipped: ['gone-missing'], failed: [] });
    const since = await get(`?since=${d.total - 2}`); assert.strictEqual(since.lines.length, 2);
    const all = JSON.stringify(d.lines); assert.ok(!all.includes('sekret-value-123')); assert.ok(!all.includes('/etc'));
    assert.strictEqual(head(dirty.dir), originHead(dirty.name));
    assert.strictEqual((await post('/api/projects/fetch', {})).status, 200); // free again
    assert.strictEqual((await post('/api/projects/sync/cancel', { id: d.id })).status, 409);
  } finally { child.kill(); }
});
