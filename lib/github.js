// The Github tab: the queries of the old core-dev-hub page, run through the machine's `gh` login (never a token in the
// browser), normalised into one payload the dashboard renders. Pure functions plus a runner that takes an injectable
// `gh(args)`, so tests need no network. Read-only: only GET requests are made.
'use strict';
const cp = require('child_process');
const os = require('os');
const path = require('path');
const config = require('./config');

// The org, repo list, page sizes, cache TTL, concurrency and section switches come from the effective settings (config/defaults.json
// plus the user's settings.json); the search queries stay here.
const settings = require('./settings');
const cfgNow = () => settings.effective().values.github;
const FAIL = ['failure', 'error', 'timed_out', 'cancelled', 'action_required', 'startup_failure'];
const PENDING = ['queued', 'in_progress', 'pending', 'waiting'];
// A saved personal access token: classic ghp_, fine-grained github_pat_, or an oauth-style gho_/ghu_/ghs_ token.
const TOKEN_RE = /^[A-Za-z0-9_]{20,255}$/;
const TOKEN_LIKE = /\b(?:gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,})/g;
const validToken = (t) => typeof t === 'string' && TOKEN_RE.test(t);
// Remove a token (exact value, and anything that looks like a GitHub token) from text that may be shown or logged.
const scrub = (text, token) => { let s = String(text == null ? '' : text); if (token) s = s.split(token).join('[token]'); return s.replace(TOKEN_LIKE, '[token]'); };

// The saved token is the user-config secret `github-token` (lib/config.js), read fresh on each use. A loose file from an
// older location (ERGON_HOME/github-token) is moved into the user config on first read.
const SECRET = 'github-token';
function readToken() {
  try {
    const legacy = path.join(process.env.ERGON_HOME || path.join(os.homedir(), '.ergon'), 'github-token');
    config.adoptLegacySecret(SECRET, legacy);
    const t = (config.readSecret(SECRET) || '').trim(); return validToken(t) ? t : null;
  } catch { return null; }
}
const writeToken = (token) => config.writeSecret(SECRET, token);
const clearToken = () => config.removeSecret(SECRET);

const NAME_RE = /^[A-Za-z0-9_.-]+$/, SHA_RE = /^[0-9a-f]{40}$/;

// The three GitHub searches, exactly as the old page ran them (`@me` is the signed-in `gh` user).
function buildQueries(org = cfgNow().org) {
  return {
    review: `is:pr review-requested:@me -label:dependencies state:open archived:false sort:updated-desc org:${org}`,
    // Already reviewed (so GitHub cleared the review request) and still open; ones with a fresh request are in the main list.
    reviewed: `is:pr reviewed-by:@me -review-requested:@me -author:@me -label:dependencies state:open archived:false sort:updated-desc org:${org}`,
    mine: `is:pr author:@me state:open archived:false sort:updated-desc org:${org}`,
  };
}

// Fixed argument lists for `gh`. GET is explicit because `gh api -f` would otherwise POST.
const searchArgs = (q, per = cfgNow().per_page.search) => ['api', '--method', 'GET', '/search/issues', '-f', `q=${q}`, '-f', `per_page=${per}`];
const pullsArgs = (repo, org = cfgNow().org, per = cfgNow().per_page.pulls) => ['api', '--method', 'GET', `/repos/${org}/${repo}/pulls`, '-f', 'state=open', '-f', `per_page=${per}`];
const pullArgs = (owner, repo, number) => ['api', '--method', 'GET', `/repos/${owner}/${repo}/pulls/${number}`];
const checkRunsArgs = (owner, repo, sha, per = cfgNow().per_page.check_runs) => ['api', '--method', 'GET', `/repos/${owner}/${repo}/commits/${sha}/check-runs`, '-f', `per_page=${per}`];
const userArgs = () => ['api', 'user', '--jq', '.login'];

// success | failure | pending | none, from a check-runs response (same rules as the old page).
function summariseChecks(data) {
  const runs = data && data.check_runs;
  if (!runs || !runs.length) return 'none';
  const states = runs.map((r) => (r.status === 'completed' ? r.conclusion : r.status));
  if (states.some((x) => FAIL.includes(x))) return 'failure';
  if (states.some((x) => PENDING.includes(x))) return 'pending';
  return 'success';
}

const repoOf = (pr, fallback) => (pr.repository_url ? String(pr.repository_url).split('/').pop() : '') || fallback || '';
// "Bump foo from 1.2.3 to 1.2.4" in a Dependabot title.
function parseBump(title) {
  const m = String(title || '').match(/bump (.+?) from ([\d.]+) to ([\d.]+)/i);
  return m ? { name: m[1], from: m[2], to: m[3] } : { name: String(title || ''), from: '', to: '' };
}
function normalisePR(pr, extra = {}) {
  const repo = extra.repo || repoOf(pr);
  return {
    repo, number: pr.number, title: pr.title || '', url: pr.html_url || '', author: (pr.user && pr.user.login) || '', avatar: (pr.user && pr.user.avatar_url) || '',
    created: pr.created_at || null, updated: pr.updated_at || null, draft: !!pr.draft,
    labels: (pr.labels || []).map((l) => ({ name: l.name, color: /^[0-9a-fA-F]{6}$/.test(l.color || '') ? l.color : '' })),
    checks: extra.checks || 'none',
  };
}
const isDependabot = (pr) => !!pr.user && (pr.user.login === 'dependabot[bot]' || pr.user.login === 'dependabot');
// PRs grouped by repo, groups in the order of the repo list (unknown repos last), PRs keeping their order inside a group.
function groupByRepo(prs, order = cfgNow().repos) {
  const by = new Map();
  for (const p of prs) { if (!by.has(p.repo)) by.set(p.repo, []); by.get(p.repo).push(p); }
  const names = [...by.keys()].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b));
  return names.map((repo) => ({ repo, prs: by.get(repo) }));
}

// A gh failure as a message the tab can show.
function mapError(err, opts = {}) {
  const text = scrub((err && (err.stderr || err.message)) || '');
  if (err && err.code === 'ENOENT') return { code: 'no_gh', message: 'gh is not installed or not on PATH' };
  if (/gh auth login|not logged in|authentication|HTTP 401|bad credentials|GH_TOKEN/i.test(text)) return { code: 'not_logged_in', message: opts.saved ? 'GitHub rejected the saved token: replace or remove it' : 'gh is not logged in: run gh auth login' };
  if (/rate limit|HTTP 429|abuse/i.test(text)) return { code: 'rate_limited', message: 'GitHub rate limit reached, try again in a few minutes' };
  return { code: 'failed', message: 'GitHub request failed: ' + (text.split('\n').find((l) => l.trim()) || 'unknown error').trim().slice(0, 160) };
}

// `gh` through execFile: a fixed argv, never a shell. `execFile` is injectable for tests. With a saved token (the optional
// `getToken` provider) the token goes in the child's ENVIRONMENT (GH_TOKEN wins over GITHUB_TOKEN), never in argv, and any
// trace of it is scrubbed from the error before it leaves this function.
function makeGh(execFile = cp.execFile, getToken = () => null) {
  return (args) => new Promise((resolve, reject) => {
    const token = getToken();
    const env = token ? { ...process.env, GH_TOKEN: token, GH_PROMPT_DISABLED: '1' } : process.env;
    execFile('gh', args, { timeout: 30000, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8', shell: false, env }, (e, out, err) => {
      if (e) { e.stderr = scrub(err, token); e.message = scrub(e.message, token); return reject(e); }
      resolve(String(out));
    });
  });
}
// Does GitHub accept this token? Returns the login or throws.
async function verifyToken(token, execFile) { return String(await makeGh(execFile, () => token)(userArgs())).trim(); }

// Run fn over items, at most `limit` at a time, keeping order.
async function pool(items, limit, fn) {
  const out = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } }));
  return out;
}

// `settings` (the github settings values) is read on every fetch, so an edit to settings.json applies without a restart; ttlMs and
// concurrency override it (tests).
function createClient({ gh, ttlMs, concurrency, now = Date.now, saved = () => false, settings: getCfg = cfgNow } = {}) {
  let user = null, cache = null, inflight = null, gen = 0;
  const json = async (args) => JSON.parse(await gh(args));
  const getUser = async () => { if (user) return user; const g = gen, u = String(await gh(userArgs())).trim(); if (g === gen) user = u; return u; };

  async function checkStatus(pr, cfg) {
    try {
      let owner, repo;
      const m = String(pr.repository_url || '').match(/\/repos\/([^/]+)\/([^/]+)$/);
      if (m) { owner = m[1]; repo = m[2]; } else { owner = cfg.org; repo = pr._repo; }
      let sha = pr.head && pr.head.sha;
      if (!NAME_RE.test(owner || '') || !NAME_RE.test(repo || '') || !Number.isInteger(pr.number)) return 'none';
      if (!sha) sha = (await json(pullArgs(owner, repo, pr.number))).head.sha;   // search results carry no head SHA
      if (!SHA_RE.test(sha || '')) return 'none';
      return summariseChecks(await json(checkRunsArgs(owner, repo, sha, cfg.per_page.check_runs)));
    } catch { return 'none'; }
  }
  const withChecks = async (items, cfg) => {
    const checks = await pool(items, concurrency || cfg.check_concurrency, (pr) => checkStatus(pr, cfg));
    return items.map((pr, i) => normalisePR(pr, { checks: checks[i] }));
  };
  const section = async (fn) => { try { return { ...(await fn()), error: null }; } catch (e) { const m = mapError(e, { saved: saved() }); return { prs: [], error: m.message, code: m.code }; } };

  async function build() {
    const cfg = getCfg(), on = cfg.sections;
    const login = await getUser();   // a failure here (not logged in, no gh) fails the whole payload
    const q = buildQueries(cfg.org), sections = {};
    const tasks = [];
    if (on.to_review.enabled) tasks.push(section(async () => {
      const main = (await json(searchArgs(q.review, cfg.per_page.search))).items || [];
      let reviewed = []; if (on.reviewed.enabled) { try { reviewed = (await json(searchArgs(q.reviewed, cfg.per_page.search))).items || []; } catch { /* secondary list: a failure must not break the main one */ } }
      const [prs, rv] = await Promise.all([withChecks(main, cfg), withChecks(reviewed, cfg)]);
      return { prs, reviewed: rv };
    }).then((x) => { sections.review = x; }));
    if (on.my_prs.enabled) tasks.push(section(async () => ({ prs: await withChecks((await json(searchArgs(q.mine, cfg.per_page.search))).items || [], cfg) })).then((x) => { sections.mine = x; }));
    if (on.dependabot.enabled) tasks.push(section(async () => {
      const all = [];
      await Promise.all(cfg.repos.map(async (repo) => {
        try { for (const pr of await json(pullsArgs(repo, cfg.org, cfg.per_page.pulls))) if (isDependabot(pr)) all.push(normalisePR(pr, { repo })); } catch { /* repo may not exist or no access */ }
      }));
      return { prs: groupByRepo(all, cfg.repos).flatMap((g) => g.prs).map((p) => ({ ...p, bump: parseBump(p.title) })) };
    }).then((x) => { sections.dependabot = x; }));
    await Promise.all(tasks);
    return { user: login, fetchedAt: new Date(now()).toISOString(), sections };
  }

  // One refresh at a time: concurrent callers share the in-flight promise. Results are cached for ttlMs; `refresh` bypasses the cache.
  function get({ refresh = false } = {}) {
    if (inflight) return inflight;
    if (!refresh && cache && now() - cache.at < (ttlMs != null ? ttlMs : getCfg().cache_ttl_seconds * 1000)) return Promise.resolve(cache.payload);
    const g = gen;
    const p = build().then((payload) => { if (g === gen) cache = { at: now(), payload }; return payload; }).finally(() => { if (inflight === p) inflight = null; });
    return (inflight = p);
  }
  // The credential changed (token saved or removed): forget the cached payload and login so the next load uses the right one.
  function invalidate() { gen++; cache = null; user = null; inflight = null; }
  // The login of whichever credential is active, or null.
  async function login() { try { return await getUser(); } catch { return null; } }
  return { get, invalidate, login };
}

module.exports = { TOKEN_RE, validToken, scrub, readToken, writeToken, clearToken, verifyToken, buildQueries, searchArgs, pullsArgs, pullArgs, checkRunsArgs, userArgs, summariseChecks, parseBump, normalisePR, groupByRepo, isDependabot, mapError, makeGh, createClient };
