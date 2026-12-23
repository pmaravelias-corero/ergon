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
