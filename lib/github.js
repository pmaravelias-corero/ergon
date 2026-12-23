// The Github tab: the queries of the old core-dev-hub page, run through the machine's `gh` login (never a token in the
// browser), normalised into one payload the dashboard renders. Pure functions plus a runner that takes an injectable
// `gh(args)`, so tests need no network. Read-only: only GET requests are made.
'use strict';
const cp = require('child_process');

const ORG = 'corero-eng';
const REPOS = ['corelet-ta', 'corelet-ztac', 'corelet-auth-mgmt', 'corelet-user-settings', 'corelet-tenant-provisioning', 'corelet-audit-log-viewer', 'corelet-shell'];
const FAIL = ['failure', 'error', 'timed_out', 'cancelled', 'action_required', 'startup_failure'];
const PENDING = ['queued', 'in_progress', 'pending', 'waiting'];
const NAME_RE = /^[A-Za-z0-9_.-]+$/, SHA_RE = /^[0-9a-f]{40}$/;

// The three GitHub searches, exactly as the old page ran them (`@me` is the signed-in `gh` user).
function buildQueries(org = ORG) {
  return {
    review: `is:pr review-requested:@me -label:dependencies state:open archived:false sort:updated-desc org:${org}`,
    // Already reviewed (so GitHub cleared the review request) and still open; ones with a fresh request are in the main list.
    reviewed: `is:pr reviewed-by:@me -review-requested:@me -author:@me -label:dependencies state:open archived:false sort:updated-desc org:${org}`,
    mine: `is:pr author:@me state:open archived:false sort:updated-desc org:${org}`,
  };
}

// Fixed argument lists for `gh`. GET is explicit because `gh api -f` would otherwise POST.
const searchArgs = (q) => ['api', '--method', 'GET', '/search/issues', '-f', `q=${q}`, '-f', 'per_page=30'];
const pullsArgs = (repo, org = ORG) => ['api', '--method', 'GET', `/repos/${org}/${repo}/pulls`, '-f', 'state=open', '-f', 'per_page=50'];
const pullArgs = (owner, repo, number) => ['api', '--method', 'GET', `/repos/${owner}/${repo}/pulls/${number}`];
const checkRunsArgs = (owner, repo, sha) => ['api', '--method', 'GET', `/repos/${owner}/${repo}/commits/${sha}/check-runs`, '-f', 'per_page=100'];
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
function groupByRepo(prs, order = REPOS) {
  const by = new Map();
  for (const p of prs) { if (!by.has(p.repo)) by.set(p.repo, []); by.get(p.repo).push(p); }
  const names = [...by.keys()].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b));
  return names.map((repo) => ({ repo, prs: by.get(repo) }));
}

// A gh failure as a message the tab can show.
function mapError(err) {
  const text = String((err && (err.stderr || err.message)) || '');
  if (err && err.code === 'ENOENT') return { code: 'no_gh', message: 'gh is not installed or not on PATH' };
  if (/gh auth login|not logged in|authentication|HTTP 401|bad credentials|GH_TOKEN/i.test(text)) return { code: 'not_logged_in', message: 'gh is not logged in: run gh auth login' };
  if (/rate limit|HTTP 429|abuse/i.test(text)) return { code: 'rate_limited', message: 'GitHub rate limit reached, try again in a few minutes' };
  return { code: 'failed', message: 'GitHub request failed: ' + (text.split('\n').find((l) => l.trim()) || 'unknown error').trim().slice(0, 160) };
}

// `gh` through execFile: a fixed argv, never a shell. `execFile` is injectable for tests.
function makeGh(execFile = cp.execFile) {
  return (args) => new Promise((resolve, reject) => {
    execFile('gh', args, { timeout: 30000, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8', shell: false }, (e, out, err) => {
      if (e) { e.stderr = String(err || ''); return reject(e); }
      resolve(String(out));
    });
  });
}

// Run fn over items, at most `limit` at a time, keeping order.
async function pool(items, limit, fn) {
  const out = new Array(items.length); let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } }));
  return out;
}

function createClient({ gh, ttlMs = 60000, concurrency = 6, now = Date.now } = {}) {
  let user = null, cache = null, inflight = null;
  const json = async (args) => JSON.parse(await gh(args));
  const getUser = async () => user || (user = String(await gh(userArgs())).trim());

  async function checkStatus(pr) {
    try {
      let owner, repo;
      const m = String(pr.repository_url || '').match(/\/repos\/([^/]+)\/([^/]+)$/);
      if (m) { owner = m[1]; repo = m[2]; } else { owner = ORG; repo = pr._repo; }
      let sha = pr.head && pr.head.sha;
      if (!NAME_RE.test(owner || '') || !NAME_RE.test(repo || '') || !Number.isInteger(pr.number)) return 'none';
      if (!sha) sha = (await json(pullArgs(owner, repo, pr.number))).head.sha;   // search results carry no head SHA
      if (!SHA_RE.test(sha || '')) return 'none';
      return summariseChecks(await json(checkRunsArgs(owner, repo, sha)));
    } catch { return 'none'; }
  }
  const withChecks = async (items) => {
    const checks = await pool(items, concurrency, checkStatus);
    return items.map((pr, i) => normalisePR(pr, { checks: checks[i] }));
  };
  const section = async (fn) => { try { return { ...(await fn()), error: null }; } catch (e) { const m = mapError(e); return { prs: [], error: m.message, code: m.code }; } };

  async function build() {
    const login = await getUser();   // a failure here (not logged in, no gh) fails the whole payload
    const q = buildQueries();
    const [review, mine, dependabot] = await Promise.all([
      section(async () => {
        const main = (await json(searchArgs(q.review))).items || [];
        let reviewed = []; try { reviewed = (await json(searchArgs(q.reviewed))).items || []; } catch { /* secondary list: a failure must not break the main one */ }
        const [prs, rv] = await Promise.all([withChecks(main), withChecks(reviewed)]);
        return { prs, reviewed: rv };
      }),
      section(async () => ({ prs: await withChecks((await json(searchArgs(q.mine))).items || []) })),
      section(async () => {
        const all = [];
        await Promise.all(REPOS.map(async (repo) => {
          try { for (const pr of await json(pullsArgs(repo))) if (isDependabot(pr)) all.push(normalisePR(pr, { repo })); } catch { /* repo may not exist or no access */ }
        }));
        return { prs: groupByRepo(all).flatMap((g) => g.prs).map((p) => ({ ...p, bump: parseBump(p.title) })) };
      }),
    ]);
    return { user: login, fetchedAt: new Date(now()).toISOString(), sections: { review, mine, dependabot } };
  }

  // One refresh at a time: concurrent callers share the in-flight promise. Results are cached for ttlMs; `refresh` bypasses the cache.
  function get({ refresh = false } = {}) {
    if (inflight) return inflight;
    if (!refresh && cache && now() - cache.at < ttlMs) return Promise.resolve(cache.payload);
    inflight = build().then((payload) => { cache = { at: now(), payload }; return payload; }).finally(() => { inflight = null; });
    return inflight;
  }
  return { get };
}

module.exports = { ORG, REPOS, buildQueries, searchArgs, pullsArgs, pullArgs, checkRunsArgs, userArgs, summariseChecks, parseBump, normalisePR, groupByRepo, isDependabot, mapError, makeGh, createClient };
