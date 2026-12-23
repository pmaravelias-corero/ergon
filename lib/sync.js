'use strict';
// "Sync all": what ~/Projects/core-scripts/core-sync-projects does, for the tracked repos, with the questions asked in the page.
// Per repo: fetch, ask about uncommitted changes and unpushed commits, check out the default branch, hard reset it to origin,
// prune merged and gone local branches. All git calls are execFile with fixed argv (no shell). Nothing here touches the disk but git.
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { gitNet } = require('./projects');

const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', GIT_SSH_COMMAND: 'ssh -o BatchMode=yes' };
const PROTECTED = /^(main|master|develop|dev)$/;
const MAX_LINES = 5000;

// A git runner: git(dir, args, {net}) -> Promise<{ok,out,err}>. `net` goes through gitNet (https helper / ssh key). `track` gets the child.
function makeGit({ track } = {}) {
  return (dir, args, { net } = {}) => {
    if (net) return gitNet(dir, args, { onChild: track });
    return new Promise((resolve) => {
      const child = cp.execFile('git', ['-C', dir, ...args], { timeout: 60000, encoding: 'utf8', shell: false, env: GIT_ENV, maxBuffer: 8 * 1024 * 1024 },
        (e, o, err) => resolve({ ok: !e, out: String(o || ''), err: String(err || (e && e.message) || '') }));
      if (track) track(child);
    });
  };
}

const first = (s) => String(s || '').trim().split('\n').filter(Boolean).slice(0, 3).join(' | ').slice(0, 300);

// repos: [{name, dir}]. Returns { ok:[], skipped:[], failed:[], cancelled }.
async function runSync({ repos, git, prompt, emit, isCancelled = () => false, promptTimeoutMs = 600000 }) {
  const res = { ok: [], skipped: [], failed: [], cancelled: false };
  const say = (repo, level, text) => emit({ repo, level, text });
  const ask = (repo, question, options) => {
    let t;
    const timeout = new Promise((r) => { t = setTimeout(() => r('timeout'), promptTimeoutMs); });
    return Promise.race([prompt(repo, question, options), timeout]).finally(() => clearTimeout(t));
  };

  for (let i = 0; i < repos.length; i++) {
    const { name, dir } = repos[i];
    if (isCancelled()) { res.cancelled = true; for (const r of repos.slice(i)) { say(r.name, 'warn', `${r.name}: skipped (sync cancelled)`); res.skipped.push(r.name); } break; }
    say(name, 'head', `── ${name}`);
    const outcome = await syncOne({ name, dir, git, say, ask, isCancelled });
    res[outcome].push(name);
  }
  say('', 'head', '── Summary ───────────────');
  say('', 'ok', `✔ OK      : ${res.ok.length}${res.ok.length ? ` (${res.ok.join(', ')})` : ''}`);
  if (res.skipped.length) say('', 'warn', `⚠ Skipped : ${res.skipped.length} (${res.skipped.join(', ')})`);
  if (res.failed.length) say('', 'err', `✘ Failed  : ${res.failed.length} (${res.failed.join(', ')})`);
  if (res.cancelled) say('', 'warn', '⚠ Sync cancelled');
  return res;
}

async function syncOne({ name, dir, git, say, ask, isCancelled }) {
  const run = async (args, opts) => {
    const r = await git(dir, args, opts);
    if (r.ok) say(name, 'ok', `✔ git ${args.join(' ')}`);
    else say(name, 'err', `✘ git ${args.join(' ')}${first(r.err) ? `\n  ${first(r.err)}` : ''}`);
    return r;
  };
  const quiet = (args) => git(dir, args);

  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) { say(name, 'warn', '⚠ Directory not found, skipping'); return 'skipped'; }
  if (!(await quiet(['rev-parse', '--is-inside-work-tree'])).ok) { say(name, 'warn', '⚠ Not a git repository, skipping'); return 'skipped'; }

  const unstaged = await quiet(['diff', '--quiet']), staged = await quiet(['diff', '--cached', '--quiet']);
  const dirty = !unstaged.ok || !staged.ok;

  let def = '';
  const show = await quiet(['remote', 'show', 'origin']);
  const m = show.ok && /HEAD branch:\s*(\S+)/.exec(show.out);
  if (m && m[1] !== '(unknown)') def = m[1];
  if (!def) { const s = await quiet(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']); if (s.ok) def = s.out.trim().replace(/^origin\//, ''); }
  if (!def) def = 'main';
  say(name, 'info', `→ default branch: ${def}`);

  say(name, 'info', '→ fetching');
  const f = await run(['fetch', '--prune'], { net: true });
  if (!f.ok) return 'failed';
  if (isCancelled()) return 'skipped';

  let stashed = false;
  if (dirty) {
    say(name, 'warn', '⚠ Uncommitted changes (tracked files)');
    const a = await ask(name, `${name} has uncommitted changes. What now?`, [
      { key: 'stash', label: 'Stash and re-apply' }, { key: 'discard', label: 'Discard changes and continue' }, { key: 'skip', label: 'Skip this repo' }]);
    if (a === 'timeout') say(name, 'warn', '⚠ No answer in time, skipping');
    if (a !== 'stash' && a !== 'discard') { say(name, 'warn', '⚠ Skipped by choice, repo untouched'); return 'skipped'; }
    if (a === 'stash') {
      const s = await run(['stash', 'push', '-m', 'update-projects auto-stash']);
      if (!s.ok) return 'failed';
      stashed = true;
    } else say(name, 'warn', '⚠ Discarding uncommitted changes');
  }

  // Extra safety over the script: local commits on the default branch that origin does not have are lost by the reset.
  const ahead = await quiet(['log', '--format=%h %s', `origin/${def}..refs/heads/${def}`]);
  const lines = ahead.ok ? ahead.out.split('\n').filter(Boolean) : [];
  if (lines.length) {
    say(name, 'warn', `⚠ ${def} has ${lines.length} local commit${lines.length === 1 ? '' : 's'} not on origin/${def}:`);
    for (const l of lines.slice(0, 5)) say(name, 'warn', `    ${l}`);
    const a = await ask(name, `${name}: ${def} has ${lines.length} unpushed commit${lines.length === 1 ? '' : 's'}. The reset would drop them.`, [
      { key: 'reset', label: 'Reset anyway' }, { key: 'skip', label: 'Skip this repo' }]);
    if (a !== 'reset') {
      if (a === 'timeout') say(name, 'warn', '⚠ No answer in time, skipping');
      say(name, 'warn', '⚠ Skipped by choice');
      if (stashed) { const p = await run(['stash', 'pop']); if (!p.ok) say(name, 'warn', '⚠ stash pop failed, your changes stay in the stash'); }
      return 'skipped';
    }
  }

  if (!(await run(['checkout', def])).ok) { if (stashed) say(name, 'warn', '⚠ Your changes stay in the stash'); return 'failed'; }
  if (!(await run(['reset', '--hard', `origin/${def}`])).ok) { if (stashed) say(name, 'warn', '⚠ Your changes stay in the stash'); return 'failed'; }
  if (stashed) {
    const p = await run(['stash', 'pop']);
    if (!p.ok) say(name, 'warn', '⚠ stash pop failed (conflicts?), your changes stay in the stash');
  }

  say(name, 'info', '→ pruning');
  await run(['remote', 'prune', 'origin']);
  const merged = await quiet(['branch', '--merged']);
  for (const raw of merged.out.split('\n')) {
    if (/^\*/.test(raw)) continue;
    const b = raw.replace(/^\+/, '').trim();
    if (!b || PROTECTED.test(b)) continue;
    const d = await run(['branch', '-d', b]);
    if (!d.ok) say(name, 'warn', `⚠ could not delete ${b}`);
  }
  const vv = await quiet(['branch', '-vv']);
  for (const raw of vv.out.split('\n')) {
    if (!/: gone\]/.test(raw) || /^\*/.test(raw)) continue;
    const b = raw.replace(/^\+/, '').trim().split(/\s+/)[0];
    if (!b) continue;
    const d = await run(['branch', '-D', b]);
    if (!d.ok) say(name, 'warn', `⚠ could not delete ${b}`);
  }
  say(name, 'ok', `✔ ${name} is on ${def}, at origin/${def}`);
  return 'ok';
}

// The job object the server holds: one at a time, in memory only.
function createJob({ repos, promptTimeoutMs, onDone, makeGitFn = makeGit }) {
  const job = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`, state: 'running', startedAt: new Date().toISOString(), finishedAt: null, lines: [], dropped: 0, prompt: null, summary: null };
  let pending = null, cancelled = false, child = null;
  const emit = (l) => { job.lines.push(l); if (job.lines.length > MAX_LINES) { job.lines.shift(); job.dropped++; } };
  const git = makeGitFn({ track: (c) => { child = c; } });
  const guarded = (dir, args, o) => (cancelled ? Promise.resolve({ ok: false, out: '', err: 'cancelled' }) : git(dir, args, o));
  const prompt = (repo, question, options) => new Promise((resolve) => {
    pending = { resolve, options };
    job.prompt = { repo, question, options };
    job.state = 'waiting';
  });
  const clear = () => { pending = null; job.prompt = null; if (job.state === 'waiting') job.state = 'running'; };
  job.answer = (key) => {
    if (!pending || !pending.options.some((o) => o.key === key)) return false;
    const p = pending; clear(); p.resolve(key); return true;
  };
  job.cancel = () => {
    if (job.state === 'done' || job.state === 'cancelled') return false;
    cancelled = true;
    if (pending) { const p = pending; clear(); p.resolve('skip'); }
    return true;
  };
  job.run = runSync({ repos, git: guarded, prompt, emit, isCancelled: () => cancelled, promptTimeoutMs }).then((res) => {
    job.summary = { ok: res.ok, skipped: res.skipped, failed: res.failed };
    job.state = res.cancelled || cancelled ? 'cancelled' : 'done';
  }, (e) => {
    emit({ repo: '', level: 'err', text: `✘ sync crashed: ${String(e && e.message).slice(0, 200)}` });
    job.summary = { ok: [], skipped: [], failed: ['(crashed)'] }; job.state = 'done';
  }).finally(() => { job.prompt = null; job.finishedAt = new Date().toISOString(); if (onDone) onDone(job); });
  return job;
}

// Repos come only from the settings: names under the projects root.
function reposFromSettings() {
  const v = require('./settings').effective().values;
  const root = path.resolve(require('./projects').expandHome(v.projects.root));
  return (v.github.repos || []).map((name) => ({ name, dir: path.join(root, name) }));
}

module.exports = { runSync, createJob, makeGit, reposFromSettings };
