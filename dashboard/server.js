// ergon dashboard: read-only view of run state, plus plan-gate approval. Localhost only.
'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = process.env.ERGON_HOME || path.join(os.homedir(), '.ergon');
const RUNS = path.join(HOME, 'runs');
const PORT = Number(process.env.PORT || 3040);
const HOST = '127.0.0.1';
const { withLock } = require('../lib/lock');
const KEY_RE = /^[A-Z][A-Z0-9]+-\d+$/;

const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};

function listRuns() {
  if (!fs.existsSync(RUNS)) return [];
  return fs.readdirSync(RUNS).filter((k) => KEY_RE.test(k))
    .map((k) => readJson(path.join(RUNS, k, 'state.json'), null)).filter(Boolean)
    .sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
}

function detail(key) {
  const dir = path.join(RUNS, key);
  const state = readJson(path.join(dir, 'state.json'), null);
  if (!state) return null;
  let events = [];
  try { events = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { /* none yet */ }
  const adir = path.join(dir, 'artifacts');
  const artifacts = fs.existsSync(adir) ? fs.readdirSync(adir).filter((f) => !f.startsWith('.')).sort() : [];
  return { state, events: events.slice(-200), artifacts, watch: watchStatus(dir), prstatus: readJson(path.join(dir, 'prstatus.json'), null) };
}

// Is an `ergon watch-pr` process really alive for this run? Heartbeat file plus a pid and freshness check,
// so a watcher that died with its session does not look active.
function watchStatus(dir) {
  const w = readJson(path.join(dir, 'watch.json'), null);
  if (!w) return { active: false };
  let alive = true; try { process.kill(w.pid, 0); } catch (e) { alive = e.code === 'EPERM'; }
  const fresh = Date.now() - new Date(w.last_poll).getTime() < (Number(w.interval) || 60) * 3000 + 30000;
  return alive && fresh ? { active: true, last_poll: w.last_poll, interval: w.interval } : { active: false };
}

// ---- PR status poller ---------------------------------------------------------------------------
// Every few minutes, ask GitHub (through the user's `gh`) how each open PR of an unfinished run is doing and cache
// the answer in <run>/prstatus.json (derived data; state.json stays owned by bin/ergon). Open follow-up PRs are
// refreshed by `ergon followups KEY --refresh`, so a merge flips the state without anyone running it.
// ERGON_PR_POLL_SEC sets the interval (default 30); 0 disables.
const { execFile } = require('child_process');
const PR_POLL_MS = Number(process.env.ERGON_PR_POLL_SEC ?? 30) * 1000;
const ERGON_BIN = path.join(__dirname, '..', 'bin', 'ergon');
const sh = (cmd, args) => new Promise((res) => execFile(cmd, args, { timeout: 40000, encoding: 'utf8', env: { ...process.env, ERGON_HOME: HOME } }, (e, out) => res(e ? null : out)));
const FAILED = new Set(['FAILURE', 'CANCELLED', 'TIMED_OUT', 'STARTUP_FAILURE', 'ACTION_REQUIRED']);
function summarizePr(j) {
  const checks = { total: 0, fail: 0, pending: 0 };
  for (const c of j.statusCheckRollup || []) { checks.total++; if (c.status && c.status !== 'COMPLETED') checks.pending++; else if (FAILED.has(c.conclusion) || c.state === 'FAILURE' || c.state === 'ERROR') checks.fail++; }
  return { state: j.state, review: j.reviewDecision || '', draft: !!j.isDraft, conflicts: j.mergeable === 'CONFLICTING', checks };
}
let polling = false;
async function pollPrs() {
  if (polling) return; polling = true;
  try {
    for (const s of listRuns()) {
      const items = [...Object.values(s.meta?.prs || {}), ...(s.meta?.followups || [])].filter((p) => p.slug && p.number);
      const live = items.filter((p) => p.state !== 'merged' && p.state !== 'closed');
      if (!live.length) continue;
      const prs = {};
      for (const p of live) {
        const out = await sh('gh', ['pr', 'view', String(p.number), '-R', p.slug, '--json', 'state,reviewDecision,mergeable,isDraft,statusCheckRollup']);
        if (out) { try { prs[`${p.slug}#${p.number}`] = summarizePr(JSON.parse(out)); } catch { /* ignore */ } }
      }
      if (Object.keys(prs).length) {
        const f = path.join(RUNS, s.key, 'prstatus.json');
        try { fs.writeFileSync(f + '.tmp', JSON.stringify({ updated: new Date().toISOString(), prs })); fs.renameSync(f + '.tmp', f); } catch { /* run dir gone */ }
      }
    }
  } finally { polling = false; }
}
if (PR_POLL_MS > 0) {
  sh('gh', ['--version']).then((ok) => {
    if (!ok) return console.log('PR poller: gh not found, disabled');
    console.log(`PR poller: every ${PR_POLL_MS / 1000}s via gh`);
    setTimeout(pollPrs, 5000).unref(); setInterval(pollPrs, PR_POLL_MS).unref();
  });
} else console.log('PR poller: disabled (ERGON_PR_POLL_SEC=0)');


// ---- Live agent activity -------------------------------------------------------------------
// Read-only view of what each sub-agent is doing, built from the transcripts Claude Code already writes to
// <TRANSCRIPTS>/<project>/<session>/subagents/agent-<id>.jsonl. A transcript belongs to a run when its first
// prompt contains `KEY=<ticket key>` (every stage prompt carries it). Only tool calls (name plus a short,
// redacted summary) and the agent's own messages are exposed: never thinking blocks or tool output.
const TRANSCRIPTS = process.env.ERGON_TRANSCRIPTS || path.join(os.homedir(), '.claude', 'projects');
const ACTIVITY_MAX_AGE_MS = 7 * 86400 * 1000;
const homeRe = new RegExp(os.homedir().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
const SECRET_RES = [/gh[pousr]_[A-Za-z0-9]{20,}/g, /github_pat_[A-Za-z0-9_]{20,}/g, /(Bearer|Basic)\s+[A-Za-z0-9._~+\/=-]{12,}/gi,
  /((?:pass(?:word|phrase)?|token|secret|api[_-]?key)\s*[=:]\s*)\S+/gi, /(-pass\s+pass:)\S+/gi, /AKIA[0-9A-Z]{16}/g];
const redact = (s) => SECRET_RES.reduce((a, re) => a.replace(re, (m, p1) => (p1 ? p1 : '') + '[redacted]'), String(s)).replace(homeRe, '~');
const clip = (s, n) => { s = String(s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

function summarize(name, input) {
  input = input || {};
  const target = input.file_path || input.path || input.notebook_path;
  if (target) return clip(redact(target), 200);
  if (name === 'Bash') return clip(redact(input.description ? `${input.description}: ${input.command}` : input.command || ''), 240);
  if (name === 'Grep' || name === 'Glob') return clip(redact(`${input.pattern || ''}${input.path ? ' in ' + input.path : ''}`), 200);
  if (name === 'Agent') return clip(redact(input.description || ''), 200);
  return '';
}

const tcache = new Map(); // file -> { size, mtime, key, agent, items }
function parseTranscript(file, st) {
  const c = tcache.get(file);
  if (c && c.size === st.size) return c;
  let lines;
  try { lines = fs.readFileSync(file, 'utf8').split('\n'); } catch { return c || null; }
  const meta = readJson(file.replace(/\.jsonl$/, '.meta.json'), {});
  let key = null; const items = [];
  for (const l of lines) {
    if (!l) continue;
    let d; try { d = JSON.parse(l); } catch { continue; } // a half-written last line is picked up next time
    const msg = d.message;
    if (!msg || (d.type !== 'user' && d.type !== 'assistant')) continue;
    if (!key && d.type === 'user') {
      const text = typeof msg.content === 'string' ? msg.content : (msg.content || []).map((b) => b.text || '').join(' ');
      const m = text.match(/\bKEY=([A-Z][A-Z0-9]+-\d+)/); if (m) key = m[1];
    }
    if (d.type !== 'assistant' || !Array.isArray(msg.content)) continue;
    for (const b of msg.content) {
      if (b.type === 'tool_use') {
        const inp = b.input || {};
        items.push({ t: d.timestamp, kind: 'tool', tool: b.name, text: summarize(b.name, inp),
          file: inp.file_path || inp.notebook_path || undefined,
          cmd: b.name === 'Bash' ? String(inp.command || '').slice(0, 2000) : undefined }); // raw command stays server-side; only verbs and files derived from it are exposed
      }
      else if (b.type === 'text' && b.text && b.text.trim()) items.push({ t: d.timestamp, kind: 'say', text: clip(redact(b.text), 400) });
    }
  }
  const rec = { size: st.size, mtime: st.mtimeMs, key, agent: meta.agentType || 'agent', desc: meta.description || '', id: path.basename(file, '.jsonl').replace(/^agent-/, ''), items };
  tcache.set(file, rec);
  return rec;
}

function transcriptFiles() {
  const out = [];
  let projects; try { projects = fs.readdirSync(TRANSCRIPTS); } catch { return out; }
  for (const p of projects) {
    let sessions; try { sessions = fs.readdirSync(path.join(TRANSCRIPTS, p), { withFileTypes: true }); } catch { continue; }
    for (const s of sessions) {
      if (!s.isDirectory()) continue;
      const dir = path.join(TRANSCRIPTS, p, s.name, 'subagents');
      let files; try { files = fs.readdirSync(dir); } catch { continue; }
      for (const f of files) if (/^agent-[\w-]+\.jsonl$/.test(f)) out.push(path.join(dir, f));
    }
  }
  return out;
}

// Heredoc bodies are file content, not commands: drop them before looking at what was run.
const stripHeredocs = (cmd) => String(cmd).replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\s|$)/g, ' ');
// Tools worth naming in the summary; everything else (cat, ls, cd, tail, ...) is plumbing.
const KNOWN_VERBS = new Set(['git', 'gh', 'npm', 'npx', 'pnpm', 'yarn', 'node', 'mvn', 'mvnw', 'docker', 'curl', 'ergon', 'jf', 'python', 'python3', 'make', 'go', 'helm', 'java', 'kubectl', 'tsc', 'eslint', 'vitest']);
function commandVerbs(cmd) {
  const out = new Set();
  for (const seg of stripHeredocs(cmd).split(/&&|\|\||;|\n|\|/)) {
    const tok = seg.trim().split(/\s+/).find((t) => t && !/^\w+=/.test(t) && !/^[(){]/.test(t));
    const v = tok ? tok.replace(/^.*\//, '').replace(/[^\w.-]/g, '') : '';
    if (KNOWN_VERBS.has(v)) out.add(v);
  }
  return out;
}
// Files an agent wrote through shell redirects or heredocs (`cat > file <<EOF`), since not everything goes through Edit/Write.
function redirectTargets(cmd) {
  const out = new Set();
  for (const m of stripHeredocs(String(cmd).replace(/<<-?\s*(['"]?)(\w+)\1/g, ' $&')).matchAll(/(?:^|[\s;&])\d?>>?\s*(["']?)([^\s&|;<>()"']+)\1/g)) {
    const f = m[2];
    if (!f || f.startsWith('/dev/') || /[$`*]/.test(f) || /^[-\d]/.test(f)) continue;
    out.add(f.replace(/^.*[\\/]/, ''));
  }
  return out;
}

// Condensed per-agent history for the dashboard: what each agent touched and how much it did, not each command.
function condense(r, st) {
  const tools = {}, verbs = {}, edited = new Set(), notes = [];
  for (const it of r.items) {
    if (it.kind === 'say') { notes.push({ t: it.t, text: it.text }); continue; }
    tools[it.tool] = (tools[it.tool] || 0) + 1;
    if ((it.tool === 'Edit' || it.tool === 'Write' || it.tool === 'NotebookEdit') && it.file) edited.add(it.file.replace(/^.*[\\/]/, ''));
    if (it.tool === 'Bash' && it.cmd) {
      for (const v of commandVerbs(it.cmd)) verbs[v] = (verbs[v] || 0) + 1;
      for (const f of redirectTargets(it.cmd)) edited.add(f);
    }
  }
  const real = r.items.filter((i) => i.tool !== 'SubagentHandback');
  const last = real[real.length - 1];
  return {
    id: r.id, agent: r.agent, desc: r.desc,
    start: r.items[0]?.t || null, end: new Date(st.mtimeMs).toISOString(),
    reads: (tools.Read || 0) + (tools.Grep || 0) + (tools.Glob || 0),
    commands: tools.Bash || 0,
    verbs: Object.entries(verbs).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([v, n]) => `${v} ${n}`),
    edited: [...edited],
    notes: notes.slice(-3),
    last: last ? { tool: last.tool, text: last.kind === 'tool' ? last.text : '' } : null,
  };
}

function activity(key) {
  const agents = []; const now = Date.now();
  for (const f of transcriptFiles()) {
    let st; try { st = fs.statSync(f); } catch { continue; }
    if (now - st.mtimeMs > ACTIVITY_MAX_AGE_MS) continue;
    const r = parseTranscript(f, st);
    if (!r || r.key !== key) continue;
    agents.push(condense(r, st));
  }
  agents.sort((a, b) => String(a.start).localeCompare(String(b.start)));
  return { agents };
}

// Gate resolution mirrors `ergon gate ... resolve`; it is the only write the dashboard performs.
function resolveGate(key, gate, decision, comment) {
  return withLock(path.join(RUNS, key), () => resolveGateLocked(key, gate, decision, comment));
}
function resolveGateLocked(key, gate, decision, comment) {
  const p = path.join(RUNS, key, 'state.json');
  const s = readJson(p, null);
  if (!s || !s.gates[gate] || s.gates[gate].status !== 'requested') return false;
  s.gates[gate] = { ...s.gates[gate], status: decision, resolved: new Date().toISOString(), comment: String(comment || '').slice(0, 2000) };
  if (s.status === 'waiting') s.status = 'running';
  s.updated = new Date().toISOString();
  fs.writeFileSync(p + '.tmp', JSON.stringify(s, null, 2)); fs.renameSync(p + '.tmp', p);
  fs.appendFileSync(path.join(RUNS, key, 'events.jsonl'), JSON.stringify({ t: s.updated, level: 'info', msg: `gate ${gate}: ${decision} (dashboard) ${s.gates[gate].comment}` }) + '\n');
  return true;
}

// Live updates: fs.watch on the runs dir, fanned out to SSE clients. Clients only get "this run changed";
// they refetch, so the server never has to track per-client state.
fs.mkdirSync(RUNS, { recursive: true });
const clients = new Set();
const pending = new Map();
function broadcast(key) {
  clearTimeout(pending.get(key));
  pending.set(key, setTimeout(() => {
    pending.delete(key);
    for (const c of clients) c.write(`event: change\ndata: ${JSON.stringify({ key })}\n\n`);
  }, 80)); // coalesce bursts (tmp write + rename + event append)
}
try {
  fs.watch(RUNS, { recursive: true }, (_ev, file) => {
    const key = String(file || '').split(path.sep)[0];
    if (KEY_RE.test(key) && !/\.lock|\.tmp/.test(String(file))) broadcast(key);
  });
} catch (e) { console.error('fs.watch unavailable, clients will fall back to polling:', e.message); }
// Agent transcripts live outside the runs dir; a change there pushes the owning run (known once parsed).
try {
  fs.watch(TRANSCRIPTS, { recursive: true }, (_ev, file) => {
    const m = String(file || '').match(/subagents[\\/](agent-[\w-]+)\.jsonl$/);
    if (!m) return;
    const full = path.join(TRANSCRIPTS, file);
    let key = tcache.get(full)?.key;
    if (!key) { try { key = parseTranscript(full, fs.statSync(full))?.key; } catch { /* gone */ } }
    if (key) broadcast(key);
  });
} catch (e) { console.error('transcript watch unavailable, activity updates on poll only:', e.message); }
setInterval(() => { for (const c of clients) c.write(': keepalive\n\n'); }, 20000).unref();

// Archiving: `ergon archive --older-than N` runs shortly after start and then every 6 hours, so finished runs older
// than ERGON_ARCHIVE_DAYS (default 30; 0 disables) are packed away. Manual archive/unarchive come from the UI below.
// All of it goes through the CLI, which stays the single writer of run files.
const ARCHIVE_DAYS = Number(process.env.ERGON_ARCHIVE_DAYS ?? 30);
function ergonRun(args) {
  return new Promise((res) => execFile(process.execPath, [ERGON_BIN, ...args], { timeout: 120000, encoding: 'utf8', env: { ...process.env, ERGON_HOME: HOME } }, (e, out, err) => res({ ok: !e, out: (out || '').trim(), err: ((err || '') + (e && !err ? e.message : '')).trim() })));
}
function archiveSweep() {
  if (!(ARCHIVE_DAYS > 0)) return;
  ergonRun(['archive', '--older-than', String(ARCHIVE_DAYS)]).then((r) => { if (r.ok && /^archived /m.test(r.out)) console.log(r.out); else if (!r.ok) console.error('archive sweep:', r.err); });
}
if (ARCHIVE_DAYS > 0) { setTimeout(archiveSweep, 15000).unref(); setInterval(archiveSweep, 6 * 3600 * 1000).unref(); }

require('./jira-poller').start({ runsDir: RUNS, keyRe: KEY_RE, intervalSecs: Number(process.env.ERGON_JIRA_POLL_SECS) || 60 });

// AWS SSO login button (lib/sso.js): the only command the dashboard runs besides `ergon archive`/`unarchive`.
const sso = require('../lib/sso');

// Projects tab (lib/projects.js): read-only status of the tracked clones, plus `git fetch --prune origin` (remote-tracking refs only).
const projects = require('../lib/projects').createProjects({ ergonHome: HOME });
// Sync all (lib/sync.js): what core-sync-projects does, for the tracked repos only (names come from the settings, never from the client).
// One job at a time, kept in memory until the next run, never written to disk. Mutually exclusive with Fetch all.
const syncLib = require('../lib/sync');
let syncJob = null;
const syncBusy = () => !!syncJob && (syncJob.state === 'running' || syncJob.state === 'waiting');
const SYNC_PROMPT_MS = Number(process.env.ERGON_SYNC_PROMPT_SEC || 600) * 1000;
function guardPost(req, res) {
  const origin = req.headers.origin;
  if (origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) { send(res, 403, { error: 'bad origin' }); return false; }
  if (!/application\/json/.test(req.headers['content-type'] || '')) { send(res, 415, { error: 'json only' }); return false; }
  return true;
}
function readBody(req, cb) {
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > 10000) req.destroy(); });
  req.on('end', () => { let j = null; try { j = JSON.parse(body || '{}'); } catch {} cb(j); });
}
function syncView(since) {
  const j = syncJob;
  if (!j) return { id: null, state: 'idle', startedAt: null, finishedAt: null, lines: [], total: 0, prompt: null, summary: null };
  const total = j.dropped + j.lines.length, from = Math.max(0, since - j.dropped);
  return { id: j.id, state: j.state, startedAt: j.startedAt, finishedAt: j.finishedAt, lines: j.lines.slice(from), from: j.dropped + from, total, prompt: j.prompt, summary: j.summary };
}

// Github tab (lib/github.js): read-only, through the machine's `gh` login, cached for 60 seconds, one refresh at a time.
const github = require('../lib/github');
const ghClient = github.createClient({ gh: github.makeGh(undefined, () => github.readToken()), saved: () => !!github.readToken() });
// The saved token never leaves the server: this status carries only whether one is saved and which login is active.
async function tokenStatus() { const source = github.readToken() ? 'saved' : 'gh', login = await ghClient.login(); return { configured: source === 'saved' || !!login, source, login }; }

http.createServer((req, res) => {
  // DNS-rebinding / CSRF guard: only accept our own host and origin.
  const hostOk = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '');
  if (!hostOk) return send(res, 403, { error: 'bad host' });
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;

  if (req.method === 'GET' && (p === '/' || p === '/index.html')) return send(res, 200, fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8'), 'text/html');
  if (req.method === 'GET' && p === '/api/stream') {
    if (clients.size >= 50) return send(res, 503, { error: 'too many streams' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Content-Type-Options': 'nosniff' });
    res.write('retry: 2000\n\nevent: hello\ndata: {}\n\n');
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  if (req.method === 'GET' && p === '/api/runs') return send(res, 200, listRuns());
  if (p === '/api/github/token') {
    if (req.method === 'GET') return tokenStatus().then((s) => send(res, 200, s));
    if (req.method !== 'POST' && req.method !== 'DELETE') return send(res, 405, { error: 'method not allowed' });
    const origin = req.headers.origin;
    if (origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return send(res, 403, { error: 'bad origin' });
    if (!/application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'json only' });
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 10000) req.destroy(); });
    req.on('end', async () => {
      if (req.method === 'DELETE') { github.clearToken(); ghClient.invalidate(); return send(res, 200, await tokenStatus()); }
      let b; try { b = JSON.parse(body); } catch { return send(res, 400, { error: 'bad json' }); }
      const token = b && typeof b.token === 'string' ? b.token.trim() : '';
      if (!github.validToken(token)) return send(res, 400, { error: 'That does not look like a GitHub token (letters, digits and underscores only, no spaces)' });
      try { await github.verifyToken(token); } catch { return send(res, 401, { error: 'GitHub rejected this token' }); }
      try { github.writeToken(token); } catch { return send(res, 500, { error: 'Could not save the token' }); }
      ghClient.invalidate();
      return send(res, 200, await tokenStatus());
    });
    return;
  }
  if (req.method === 'GET' && p === '/api/projects') return projects.get({ refresh: url.searchParams.get('refresh') === '1' }).then((d) => send(res, 200, d), () => send(res, 500, { error: 'could not read the projects' }));
  if (req.method === 'GET' && p === '/api/projects/sync') return send(res, 200, syncView(Math.max(0, Number(url.searchParams.get('since')) || 0)));
  if (req.method === 'POST' && p === '/api/projects/sync') {
    if (!guardPost(req, res)) return;
    return readBody(req, (j) => {
      if (!j || j.confirm !== 'sync') return send(res, 400, { error: 'send {"confirm":"sync"}' });
      if (syncBusy()) return send(res, 409, { error: 'a sync is already running' });
      if (projects.isFetching()) return send(res, 409, { error: 'Fetch all is running, wait for it to finish' });
      syncJob = syncLib.createJob({ repos: syncLib.reposFromSettings(), promptTimeoutMs: SYNC_PROMPT_MS, onDone: () => projects.invalidate() });
      send(res, 200, { id: syncJob.id });
    });
  }
  if (req.method === 'POST' && (p === '/api/projects/sync/answer' || p === '/api/projects/sync/cancel')) {
    if (!guardPost(req, res)) return;
    return readBody(req, (j) => {
      if (!j || !syncJob || j.id !== syncJob.id) return send(res, 400, { error: 'unknown sync id' });
      if (p.endsWith('/cancel')) return syncJob.cancel() ? send(res, 200, { ok: true }) : send(res, 409, { error: 'the sync is not running' });
      if (typeof j.key !== 'string' || !syncJob.answer(j.key)) return send(res, 409, { error: 'nothing to answer with that key' });
      send(res, 200, { ok: true });
    });
  }
  if (req.method === 'POST' && p === '/api/projects/fetch') {
    if (!guardPost(req, res)) return;
    if (syncBusy()) return send(res, 409, { error: 'Sync all is running, wait for it to finish' });
    req.on('data', () => {}); // the body is ignored
    req.on('end', () => projects.fetchAll().then((d) => send(res, 200, d), () => send(res, 500, { error: 'fetch failed' })));
    return;
  }
  if (req.method === 'GET' && p === '/api/config') {
    // Settings only, never secrets: for the GitHub token just whether one is saved and which credential is in use.
    const e = require('../lib/settings').effective(), saved = !!github.readToken();
    return send(res, 200, { values: e.values, sources: e.sources, issues: e.issues, descriptions: e.descriptions, defaults: e.defaults, paths: e.paths, secrets: { 'github-token': { configured: saved, source: saved ? 'saved' : 'gh' } } });
  }
  if (req.method === 'GET' && p === '/api/github/prs') {
    return ghClient.get({ refresh: url.searchParams.get('refresh') === '1' }).then((d) => send(res, 200, d), (e) => { const m = github.mapError(e); send(res, 503, { error: m.message, code: m.code }); });
  }
  if (req.method === 'GET' && p === '/api/rules') { try { return send(res, 200, require('../lib/rules').collect({ root: path.resolve(__dirname, '..') })); } catch (e) { return send(res, 500, { error: String(e.message || e) }); } }
  let m;
  if (req.method === 'GET' && (m = p.match(/^\/api\/runs\/([A-Z0-9-]+)$/)) && KEY_RE.test(m[1])) {
    const d = detail(m[1]); return d ? send(res, 200, d) : send(res, 404, { error: 'not found' });
  }
  if (req.method === 'GET' && (m = p.match(/^\/api\/runs\/([A-Z0-9-]+)\/activity$/)) && KEY_RE.test(m[1])) return send(res, 200, activity(m[1]));
  if (req.method === 'GET' && (m = p.match(/^\/api\/runs\/([A-Z0-9-]+)\/artifact$/)) && KEY_RE.test(m[1])) {
    const name = path.basename(url.searchParams.get('name') || ''); // basename blocks traversal
    const f = path.join(RUNS, m[1], 'artifacts', name);
    return fs.existsSync(f) && fs.statSync(f).isFile() ? send(res, 200, fs.readFileSync(f, 'utf8'), 'text/plain') : send(res, 404, { error: 'not found' });
  }
  if (req.method === 'POST' && p === '/api/gate') {
    const origin = req.headers.origin;
    if (origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return send(res, 403, { error: 'bad origin' });
    if (!/application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'json only' });
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 10000) req.destroy(); });
    req.on('end', () => {
      try {
        const b = JSON.parse(body);
        if (!KEY_RE.test(b.key) || !['approved', 'rejected'].includes(b.decision) || !/^[a-z]+$/.test(b.gate)) return send(res, 400, { error: 'bad request' });
        return send(res, resolveGate(b.key, b.gate, b.decision, b.comment) ? 200 : 409, { ok: true });
      } catch { return send(res, 400, { error: 'bad json' }); }
    });
    return;
  }
  if (req.method === 'POST' && p === '/api/archive') {
    const origin = req.headers.origin;
    if (origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return send(res, 403, { error: 'bad origin' });
    if (!/application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'json only' });
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 10000) req.destroy(); });
    req.on('end', async () => {
      let b; try { b = JSON.parse(body); } catch { return send(res, 400, { error: 'bad json' }); }
      if (!KEY_RE.test(b.key) || !['archive', 'unarchive'].includes(b.action)) return send(res, 400, { error: 'bad request' });
      const r = await ergonRun([b.action, b.key]);
      broadcast(b.key);
      return send(res, r.ok ? 200 : 409, r.ok ? { ok: true } : { error: r.err.replace(/^ergon: /, '') });
    });
    return;
  }
  if (req.method === 'GET' && p === '/api/sso') return send(res, 200, sso.status());
  if (req.method === 'POST' && p === '/api/sso') {
    // Same guards as /api/gate. The body is ignored: the command is fixed.
    const origin = req.headers.origin;
    if (origin && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)) return send(res, 403, { error: 'bad origin' });
    if (!/application\/json/.test(req.headers['content-type'])) return send(res, 415, { error: 'json only' });
    req.resume();
    return req.on('end', () => send(res, 200, sso.start()));
  }
  send(res, 404, { error: 'not found' });
}).listen(PORT, HOST, () => console.log(`ergon dashboard: http://${HOST}:${PORT}  (runs: ${RUNS})`));
