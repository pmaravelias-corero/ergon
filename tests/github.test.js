// Run with: node --test tests/
// The Github tab's query and shaping logic with a fake `gh`: no network.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const g = require('../lib/github');

const sha = 'a'.repeat(40);
const searchItem = (n, repo, extra = {}) => ({
  number: n, title: `Fix thing ${n}`, html_url: `https://github.com/corero-eng/${repo}/pull/${n}`, repository_url: `https://api.github.com/repos/corero-eng/${repo}`,
  user: { login: 'alice', avatar_url: 'https://avatars.githubusercontent.com/u/1' }, created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-02T10:00:00Z', draft: false,
  labels: [{ name: 'bug', color: 'd73a4a' }, { name: 'odd', color: null }], ...extra,
});
const depPull = (n, title) => ({ number: n, title, html_url: `https://github.com/corero-eng/x/pull/${n}`, user: { login: 'dependabot[bot]', avatar_url: '' }, created_at: '2026-12-10T00:00:00Z', labels: [{ name: 'dependencies', color: '0366d6' }], head: { sha } });
const runs = (...states) => ({ check_runs: states.map(([status, conclusion]) => ({ status, conclusion })) });

// A fake gh keyed by the endpoint, recording every argv.
function fakeGh(over = {}) {
  const calls = [];
  const gh = async (args) => {
    calls.push(args);
    const ep = args.find((a) => a.startsWith('/')) || args.join(' ');
    const q = (args.find((a) => a.startsWith('q=')) || '').slice(2);
    if (over[ep]) return typeof over[ep] === 'function' ? over[ep](args, q) : over[ep];
    if (args[1] === 'user' || args[0] === 'api' && args[1] === 'user') return 'octo\n';
    if (ep === '/search/issues') {
      if (q.startsWith('is:pr review-requested')) return JSON.stringify({ items: [searchItem(1, 'corelet-ta'), searchItem(2, 'corelet-shell', { draft: true })] });
      if (q.startsWith('is:pr reviewed-by')) return JSON.stringify({ items: [searchItem(3, 'corelet-ta')] });
      return JSON.stringify({ items: [searchItem(4, 'corelet-ztac')] });
    }
    if (/\/pulls$/.test(ep)) return JSON.stringify(/corelet-(ta|shell)\//.test(ep) ? [depPull(10, 'Bump lodash from 4.17.20 to 4.17.21'), { ...depPull(11, 'human'), user: { login: 'bob' } }, depPull(12, 'Chore: update things')] : []);
    if (/\/pulls\/\d+$/.test(ep)) return JSON.stringify({ head: { sha } });
    if (/check-runs$/.test(ep)) return JSON.stringify(ep.includes('/pulls') ? {} : runs(['completed', 'success']));
    throw new Error('unexpected ' + args.join(' '));
  };
  return { gh, calls };
}

test('queries are the three searches of the old page', () => {
  const q = g.buildQueries();
  assert.strictEqual(q.review, 'is:pr review-requested:@me -label:dependencies state:open archived:false sort:updated-desc org:corero-eng');
  assert.strictEqual(q.reviewed, 'is:pr reviewed-by:@me -review-requested:@me -author:@me -label:dependencies state:open archived:false sort:updated-desc org:corero-eng');
  assert.strictEqual(q.mine, 'is:pr author:@me state:open archived:false sort:updated-desc org:corero-eng');
  assert.deepStrictEqual(g.searchArgs(q.mine), ['api', '--method', 'GET', '/search/issues', '-f', `q=${q.mine}`, '-f', 'per_page=30']);
  assert.deepStrictEqual(g.pullsArgs('corelet-ta'), ['api', '--method', 'GET', '/repos/corero-eng/corelet-ta/pulls', '-f', 'state=open', '-f', 'per_page=50']);
  assert.deepStrictEqual(g.checkRunsArgs('o', 'r', sha).slice(0, 4), ['api', '--method', 'GET', `/repos/o/r/commits/${sha}/check-runs`]);
});

test('check status: success, failure, pending, none', () => {
  assert.strictEqual(g.summariseChecks(runs(['completed', 'success'], ['completed', 'skipped'])), 'success');
  assert.strictEqual(g.summariseChecks(runs(['completed', 'success'], ['completed', 'timed_out'])), 'failure');
  assert.strictEqual(g.summariseChecks(runs(['completed', 'success'], ['in_progress', null])), 'pending');
  assert.strictEqual(g.summariseChecks(runs(['completed', 'failure'], ['queued', null])), 'failure');   // failure wins over pending
  assert.strictEqual(g.summariseChecks({ check_runs: [] }), 'none');
  assert.strictEqual(g.summariseChecks({}), 'none');
});

test('normalisation of a search item and the Dependabot title', () => {
  const n = g.normalisePR(searchItem(7, 'corelet-ta'), { checks: 'failure' });
  assert.deepStrictEqual([n.repo, n.number, n.author, n.draft, n.checks, n.url], ['corelet-ta', 7, 'alice', false, 'failure', 'https://github.com/corero-eng/corelet-ta/pull/7']);
  assert.deepStrictEqual(n.labels, [{ name: 'bug', color: 'd73a4a' }, { name: 'odd', color: '' }]);
  assert.deepStrictEqual(g.parseBump('Bump @babel/core from 7.1.0 to 7.2.1 in /ui'), { name: '@babel/core', from: '7.1.0', to: '7.2.1' });
  assert.deepStrictEqual(g.parseBump('Chore: update things'), { name: 'Chore: update things', from: '', to: '' });
});

test('Dependabot grouping follows the repo order and keeps PR order', () => {
  const gs = g.groupByRepo([{ repo: 'corelet-shell', number: 1 }, { repo: 'corelet-ta', number: 2 }, { repo: 'other', number: 3 }, { repo: 'corelet-shell', number: 4 }]);
  assert.deepStrictEqual(gs.map((x) => [x.repo, x.prs.map((p) => p.number)]), [['corelet-ta', [2]], ['corelet-shell', [1, 4]], ['other', [3]]]);
  assert.ok(g.isDependabot({ user: { login: 'dependabot' } }) && g.isDependabot({ user: { login: 'dependabot[bot]' } }) && !g.isDependabot({ user: { login: 'bob' } }));
});

test('the payload has every section, with checks, reviewed list, and only Dependabot authors', async () => {
  const { gh, calls } = fakeGh();
  const p = await g.createClient({ gh }).get();
  assert.strictEqual(p.user, 'octo');
  assert.deepStrictEqual(p.sections.review.prs.map((x) => [x.repo, x.number, x.draft, x.checks]), [['corelet-ta', 1, false, 'success'], ['corelet-shell', 2, true, 'success']]);
  assert.deepStrictEqual(p.sections.review.reviewed.map((x) => x.number), [3]);
  assert.deepStrictEqual(p.sections.mine.prs.map((x) => x.number), [4]);
  const d = p.sections.dependabot.prs;
  assert.deepStrictEqual(d.map((x) => [x.repo, x.number]), [['corelet-ta', 10], ['corelet-ta', 12], ['corelet-shell', 10], ['corelet-shell', 12]]);
  assert.deepStrictEqual(d[0].bump, { name: 'lodash', from: '4.17.20', to: '4.17.21' });
  assert.ok(calls.some((a) => a.includes(`/repos/corero-eng/corelet-ta/pulls/1`)));   // head SHA resolved from the PR, then check-runs
  assert.ok(calls.every((a) => a[0] === 'api' && (a.includes('--method') ? a[a.indexOf('--method') + 1] === 'GET' : a[1] === 'user')));
});

test('a failing section shows its own error; a failing reviewed list is silent', async () => {
  const bad = Object.assign(new Error('x'), { stderr: 'HTTP 403: API rate limit exceeded' });
  const { gh } = fakeGh({ '/search/issues': (a, q) => { if (q.startsWith('is:pr author')) throw bad; if (q.startsWith('is:pr reviewed-by')) throw bad; return JSON.stringify({ items: [searchItem(1, 'corelet-ta')] }); } });
  const p = await g.createClient({ gh }).get();
  assert.match(p.sections.mine.error, /rate limit/); assert.deepStrictEqual(p.sections.mine.prs, []);
  assert.strictEqual(p.sections.review.error, null); assert.deepStrictEqual(p.sections.review.reviewed, []); assert.strictEqual(p.sections.review.prs.length, 1);
});

test('gh not logged in or missing maps to a clear message and fails the whole payload', async () => {
  const notIn = Object.assign(new Error('exit 4'), { code: 4, stderr: 'To get started with GitHub CLI, please run:  gh auth login\n' });
  assert.deepStrictEqual(g.mapError(notIn), { code: 'not_logged_in', message: 'gh is not logged in: run gh auth login' });
  assert.strictEqual(g.mapError(Object.assign(new Error('spawn gh ENOENT'), { code: 'ENOENT' })).code, 'no_gh');
  assert.strictEqual(g.mapError(Object.assign(new Error('x'), { stderr: 'gh: Bad credentials (HTTP 401)' })).code, 'not_logged_in');
  assert.strictEqual(g.mapError(new Error('boom')).code, 'failed');
  await assert.rejects(g.createClient({ gh: async () => { throw notIn; } }).get(), (e) => g.mapError(e).code === 'not_logged_in');
});

test('results are cached, refresh bypasses the cache, concurrent callers share one fetch', async () => {
  let t = 1000; const { gh, calls } = fakeGh(); const c = g.createClient({ gh, now: () => t });
  const [a, b] = await Promise.all([c.get(), c.get({ refresh: true })]);
  assert.strictEqual(a, b); const n = calls.length;
  assert.strictEqual(await c.get(), a); t += 59000; assert.strictEqual(await c.get(), a); assert.strictEqual(calls.length, n);   // cached
  t += 2000; const again = await c.get(); assert.notStrictEqual(again, a);                                                        // expired
  const after = calls.length; const r = await c.get({ refresh: true }); assert.notStrictEqual(r, again); assert.ok(calls.length > after);
  assert.strictEqual(calls.filter((x) => x[1] === 'user').length, 1, 'the username is cached');
});

test('check lookups are bounded to the concurrency limit', async () => {
  let live = 0, peak = 0;
  const items = Array.from({ length: 20 }, (_, i) => searchItem(i + 1, 'corelet-ta'));
  const { gh } = fakeGh({ '/search/issues': (a, q) => JSON.stringify({ items: q.startsWith('is:pr review-requested') ? items : [] }),
    [`/repos/corero-eng/corelet-ta/commits/${sha}/check-runs`]: async () => { live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 5)); live--; return JSON.stringify(runs(['completed', 'success'])); } });
  const wrapped = async (args) => (args.includes('--method') && /\/pulls\/\d+$/.test(args[3]) ? JSON.stringify({ head: { sha } }) : gh(args));
  await g.createClient({ gh: wrapped, concurrency: 6 }).get();
  assert.ok(peak <= 6 && peak > 1, `peak ${peak}`);
});

test('the real runner uses execFile with a fixed argv array and no shell', async () => {
  const seen = [];
  const run = g.makeGh((cmd, args, opts, cb) => { seen.push([cmd, args, opts]); cb(null, 'octo\n', ''); });
  assert.strictEqual(await run(g.userArgs()), 'octo\n');
  assert.strictEqual(seen[0][0], 'gh'); assert.ok(Array.isArray(seen[0][1]) && seen[0][1].every((x) => typeof x === 'string')); assert.strictEqual(seen[0][2].shell, false);
  const fail = g.makeGh((cmd, args, opts, cb) => cb(Object.assign(new Error('x'), { code: 1 }), '', 'gh auth login'));
  await assert.rejects(fail(['api', 'user']), (e) => /gh auth login/.test(e.stderr));
});

// ---- the saved token: shape, storage in the user config, env-only passing, scrubbing, and the server endpoints
const fs = require('fs'), os = require('os'), path = require('path'), { spawn } = require('child_process');
const FAKE = 'ghp_TESTTOKEN0123456789abcdefABCDEF', BADTOK = 'ghp_REJECTEDTOKEN0123456789abcdef';

test('token shape: classic, fine-grained and oauth-style tokens pass; spaces, symbols and short ones do not', () => {
  for (const ok of [FAKE, 'github_pat_11ABCDEFG0abcdefghijklmnop_qrstuvwxyz0123456789', 'gho_' + 'a'.repeat(36), 'ghu_' + 'B'.repeat(36), 'ghs_' + '1'.repeat(36)]) assert.ok(g.validToken(ok), ok);
  for (const bad of ['', 'ghp_short', FAKE + ' x', ' ' + FAKE, FAKE + '\n', 'ghp_' + 'a'.repeat(300), 'ghp_abc$def0123456789012345', 'ghp-abc0123456789012345678', null, 5, {}]) assert.ok(!g.validToken(bad), String(bad));
});

test('the runner passes the token in the environment only, never in argv; no token means the machine login as before', async () => {
  const seen = [];
  const run = g.makeGh((cmd, args, opts, cb) => { seen.push({ args, env: opts.env }); cb(null, 'octo\n', ''); }, () => FAKE);
  await run(g.userArgs());
  assert.strictEqual(seen[0].env.GH_TOKEN, FAKE); assert.strictEqual(seen[0].env.GH_PROMPT_DISABLED, '1'); assert.ok(!JSON.stringify(seen[0].args).includes(FAKE));
  const plain = g.makeGh((cmd, args, opts, cb) => { seen.push({ args, env: opts.env }); cb(null, 'x', ''); });
  await plain(g.userArgs()); assert.strictEqual(seen[1].env, process.env);   // untouched
});

test('error text never carries the token or anything token-shaped', async () => {
  const run = g.makeGh((cmd, args, opts, cb) => cb(Object.assign(new Error(`Command failed ${FAKE}`), { code: 1 }), '', `HTTP 401 for ${FAKE} and github_pat_11ABCDEFG0abcdefghij and ghs_${'z'.repeat(20)}`), () => FAKE);
  await assert.rejects(run(['api', 'user']), (e) => { const s = e.stderr + e.message + g.mapError(e).message; assert.ok(!/ghp_|github_pat_|ghs_/.test(s), s); return true; });
  assert.ok(!/ghp_/.test(g.mapError(new Error('boom ' + FAKE)).message));
  assert.match(g.mapError(Object.assign(new Error('x'), { stderr: 'HTTP 401' }), { saved: true }).message, /saved token/);
});

test('invalidate clears the cached payload and login, and a fetch in flight cannot repopulate the cache', async () => {
  let who = 'one';
  const { gh } = fakeGh();
  const c = g.createClient({ gh: async (a) => (a[1] === 'user' ? who + '\n' : gh(a)) });
  assert.strictEqual(await c.login(), 'one'); who = 'two'; assert.strictEqual(await c.login(), 'one');   // cached
  c.invalidate(); assert.strictEqual(await c.login(), 'two');
  const p1 = await c.get(); c.invalidate(); who = 'three'; const p2 = await c.get(); assert.notStrictEqual(p1, p2); assert.strictEqual(p2.user, 'three');
});

// A real server on a spare port with a fake gh on PATH that accepts only FAKE and echoes a rejected token in its error.
async function withServer(fn) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-gt-')), bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-gtbin-'));
  fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh
if [ -n "$GH_TOKEN" ]; then
  if [ "$GH_TOKEN" = "${FAKE}" ]; then
    if [ "$1" = "api" ] && [ "$2" = "user" ]; then echo saveduser; else echo '{"items":[]}'; fi; exit 0
  fi
  echo "HTTP 401: Bad credentials $GH_TOKEN" >&2; exit 1
fi
if [ "$1" = "api" ] && [ "$2" = "user" ]; then echo machineuser; else echo '{"items":[]}'; fi
`, { mode: 0o755 });
  const port = 3954, base = `http://127.0.0.1:${port}`;
  const env = { ...process.env, ERGON_HOME: home, ERGON_SETTINGS_FILE: path.join(home, 'config', 'settings.json'), PORT: String(port), PATH: `${bin}:${process.env.PATH}`, ERGON_PR_POLL_SEC: '0', ERGON_ARCHIVE_DAYS: '0' }; delete env.GH_TOKEN; delete env.GITHUB_TOKEN;
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'dashboard', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = ''; child.stdout.on('data', (d) => { logs += d; }); child.stderr.on('data', (d) => { logs += d; });
  try {
    let up = false; for (let i = 0; i < 60 && !up; i++) { try { await fetch(base + '/api/github/token'); up = true; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    assert.ok(up, 'server did not start');
    const J = { 'Content-Type': 'application/json' };
    const call = async (method, body, headers = J) => { const r = await fetch(base + '/api/github/token', { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }); const text = await r.text(); return { status: r.status, text, json: JSON.parse(text) }; };
    await fn({ home, base, call, J, logs: () => logs });
  } finally { child.kill(); fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(bin, { recursive: true, force: true }); }
}

test('token endpoints: status, bad shape, rejected token saves nothing, good token saved at 0600 in the user config, remove', async () => {
  await withServer(async ({ home, base, call, logs }) => {
    const file = path.join(home, 'config', 'github-token'); const bodies = [];
    let r = await call('GET'); bodies.push(r.text); assert.deepStrictEqual(r.json, { configured: true, source: 'gh', login: 'machineuser' });
    r = await call('POST', { token: 'not a token' }); bodies.push(r.text); assert.strictEqual(r.status, 400); assert.ok(!r.text.includes('not a token'));
    r = await call('POST', {}); assert.strictEqual(r.status, 400);
    r = await call('POST', { token: BADTOK }); bodies.push(r.text); assert.strictEqual(r.status, 401); assert.strictEqual(r.json.error, 'GitHub rejected this token');
    assert.ok(!fs.existsSync(file) && !fs.existsSync(path.join(home, 'github-token')), 'a rejected token is not saved');
    r = await call('POST', { token: '  ' + FAKE + '  ' }); bodies.push(r.text); assert.strictEqual(r.status, 200); assert.deepStrictEqual(r.json, { configured: true, source: 'saved', login: 'saveduser' });
    assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600); assert.strictEqual(fs.statSync(path.dirname(file)).mode & 0o777, 0o700); assert.strictEqual(fs.readFileSync(file, 'utf8').trim(), FAKE);
    assert.ok(!file.startsWith(path.join(home, 'runs')));
    r = await call('GET'); bodies.push(r.text); assert.deepStrictEqual(r.json, { configured: true, source: 'saved', login: 'saveduser' });
    const prs = await (await fetch(base + '/api/github/prs?refresh=1')).text(); bodies.push(prs); assert.strictEqual(JSON.parse(prs).user, 'saveduser');   // cache invalidated, saved token used
    r = await call('DELETE', undefined); bodies.push(r.text); assert.deepStrictEqual(r.json, { configured: true, source: 'gh', login: 'machineuser' });
    assert.ok(!fs.existsSync(file));
    assert.strictEqual(JSON.parse(await (await fetch(base + '/api/github/prs')).text()).user, 'machineuser');   // and back to the machine login
    for (const b of bodies) assert.ok(!b.includes(FAKE) && !b.includes('TESTTOKEN') && !b.includes('REJECTEDTOKEN'), b);
    assert.ok(!logs().includes('TESTTOKEN') && !logs().includes('REJECTEDTOKEN'));
    for (const f of fs.readdirSync(home, { recursive: true })) { const p = path.join(home, String(f)); if (fs.statSync(p).isFile()) assert.ok(!fs.readFileSync(p, 'utf8').includes(FAKE), p + ' holds the token'); }
  });
});

test('token endpoints: foreign origin gets 403 and a non-JSON content type gets 415, and nothing is saved', async () => {
  await withServer(async ({ call, J, home }) => {
    for (const m of ['POST', 'DELETE']) {
      let r = await call(m, { token: FAKE }, { ...J, Origin: 'http://evil.example' }); assert.strictEqual(r.status, 403);
      r = await call(m, { token: FAKE }, { 'Content-Type': 'text/plain' }); assert.strictEqual(r.status, 415);
    }
    assert.ok(!fs.existsSync(path.join(home, 'config', 'github-token')));
  });
});

test('a loose token file from the old location is moved into the user config on first read', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-legacy-')); const was = process.env.ERGON_HOME; process.env.ERGON_HOME = home;
  try {
    fs.writeFileSync(path.join(home, 'github-token'), FAKE + '\n');
    assert.strictEqual(g.readToken(), FAKE);
    assert.ok(!fs.existsSync(path.join(home, 'github-token'))); assert.strictEqual(fs.readFileSync(path.join(home, 'config', 'github-token'), 'utf8').trim(), FAKE);
    g.clearToken(); assert.strictEqual(g.readToken(), null);
  } finally { process.env.ERGON_HOME = was; fs.rmSync(home, { recursive: true, force: true }); }
});

// ---- the effective settings feed this module
const settingsMod = require('../lib/settings');
const cfgWith = (patch) => { const { defaults } = settingsMod.readDefaults(); return settingsMod.compute(defaults, patch).values.github; };

test('settings feed the repo list, page sizes, TTL, concurrency and section switches', async () => {
  const cfg = cfgWith({ github: { org: 'acme', repos: ['r-one', 'r-two'], per_page: { search: 10, pulls: 20, check_runs: 30 }, cache_ttl_seconds: 5, check_concurrency: 2, sections: { my_prs: { enabled: false }, reviewed: { enabled: false } } } });
  assert.deepStrictEqual(g.pullsArgs('r-one', cfg.org, cfg.per_page.pulls).slice(4), ['-f', 'state=open', '-f', 'per_page=20']);
  assert.match(g.buildQueries(cfg.org).mine, /org:acme$/); assert.deepStrictEqual(g.searchArgs('q', 10).slice(-2), ['-f', 'per_page=10']);
  const { gh, calls } = fakeGh(); let t = 0;
  const c = g.createClient({ gh, now: () => t, settings: () => cfg });
  const p = await c.get();
  assert.deepStrictEqual(Object.keys(p.sections).sort(), ['dependabot', 'review']);   // my_prs disabled, so not even fetched
  assert.ok(calls.some((a) => a.includes('/repos/acme/r-one/pulls') && a.includes('per_page=20'))); assert.ok(calls.some((a) => a.includes('/repos/acme/r-two/pulls')));
  assert.ok(!calls.some((a) => a.includes('/repos/corero-eng/corelet-ta/pulls')));
  assert.ok(!calls.some((a) => (a.find((x) => String(x).startsWith('q=')) || '').startsWith('is:pr author')) && !calls.some((a) => (a.find((x) => String(x).startsWith('q=')) || '').startsWith('is:pr reviewed-by')));
  const n = calls.length; t = 4999; await c.get(); assert.strictEqual(calls.length, n); t = 5001; await c.get(); assert.ok(calls.length > n);   // the 5 second TTL applies
});

test('the default settings reproduce the old constants: 8 repos (7 corelets plus corelet-alerts), 60 second TTL, concurrency 6, all four sections', async () => {
  const cfg = cfgWith({}); assert.strictEqual(cfg.repos.length, 8); assert.deepStrictEqual(g.pullsArgs('x').slice(-2), ['-f', 'per_page=50']);
  const { gh } = fakeGh(); const p = await g.createClient({ gh }).get();
  assert.deepStrictEqual(Object.keys(p.sections).sort(), ['dependabot', 'mine', 'review']);
});

test('GET /api/config returns values, sources, issues and paths, follows edits live, and never carries a secret', async () => {
  await withServer(async ({ home, base, call }) => {
    const get = async () => { const r = await fetch(base + '/api/config'); const text = await r.text(); return { status: r.status, text, json: JSON.parse(text) }; };
    let r = await get(); assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(Object.keys(r.json).sort(), ['defaults', 'descriptions', 'issues', 'paths', 'secrets', 'sources', 'values']);
    assert.strictEqual(r.json.values.github.cache_ttl_seconds, 60); assert.strictEqual(r.json.sources['github.cache_ttl_seconds'], 'default');
    assert.deepStrictEqual(r.json.paths, { ergonHome: home, userConfigDir: path.join(home, 'config'), settingsFile: path.join(home, 'config', 'settings.json'), settingsExists: false, defaultsFile: path.join(__dirname, '..', 'config', 'defaults.json'), runsDir: path.join(home, 'runs') });
    assert.deepStrictEqual(r.json.secrets, { 'github-token': { configured: false, source: 'gh' } }); assert.strictEqual(r.json.defaults.github.cache_ttl_seconds, 60, 'the payload carries the shipped defaults');
    await call('POST', { token: FAKE });
    fs.writeFileSync(path.join(home, 'config', 'settings.json'), JSON.stringify({ github: { cache_ttl_seconds: 7 }, mystery: 1, token: FAKE }));
    r = await get();
    assert.strictEqual(r.json.values.github.cache_ttl_seconds, 7); assert.strictEqual(r.json.sources['github.cache_ttl_seconds'], 'user');   // no restart needed
    assert.deepStrictEqual(r.json.issues.map((i) => i.path).sort(), ['mystery', 'token']);
    assert.deepStrictEqual(r.json.secrets, { 'github-token': { configured: true, source: 'saved' } });
    assert.ok(!r.text.includes(FAKE) && !r.text.includes('TESTTOKEN'));
    const keys = (o, out = []) => { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { out.push(k); keys(v, out); } return out; };
    assert.deepStrictEqual(keys({ values: r.json.values, sources: r.json.sources, paths: r.json.paths }).filter((k) => /token|secret|password/i.test(k)), []);
  });
});
