// The tracked-repos enforcement: Ergon only works on github.repos. Temp ERGON_HOME and a settings override; no network.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const BIN = path.join(__dirname, '..', 'bin', 'ergon');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-repos-'));
const SETTINGS = path.join(HOME, 'settings.json');
const setRepos = (list) => fs.writeFileSync(SETTINGS, JSON.stringify(list ? { github: { repos: list } } : {}));
setRepos(['alpha', 'beta']);
const ergon = (...a) => spawnSync(process.execPath, [BIN, ...a], { encoding: 'utf8', env: { ...process.env, ERGON_HOME: HOME, ERGON_SETTINGS_FILE: SETTINGS, ERGON_SSH_SETUP: 'true' } });
const ok = (r) => assert.strictEqual(r.status, 0, r.stderr + r.stdout);
const refused = (r) => { assert.strictEqual(r.status, 3, r.stderr + r.stdout); assert.match(r.stderr, /"gamma" is not tracked/); assert.match(r.stderr, /allowed: alpha, beta/); assert.match(r.stderr, /github\.repos/); assert.match(r.stderr, /replaces the whole list/); };
const state = (k) => JSON.parse(fs.readFileSync(path.join(HOME, 'runs', k, 'state.json'), 'utf8'));
const patch = (k, f) => { const s = state(k); f(s); fs.writeFileSync(path.join(HOME, 'runs', k, 'state.json'), JSON.stringify(s)); };
test.after(() => fs.rmSync(HOME, { recursive: true, force: true }));

test('the shipped defaults track corelet-alerts and the CORE-1600 repos', () => {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'defaults.json'), 'utf8')).github.repos;
  for (const r of ['corelet-alerts', 'corelet-audit-log-viewer', 'corelet-shell']) assert.ok(d.includes(r), r);
});

test('set, start and pr refuse a repo outside github.repos and accept one inside it', () => {
  ok(ergon('init', 'CORE-9800'));
  refused(ergon('set', 'CORE-9800', 'repos=alpha,gamma'));
  refused(ergon('set', 'CORE-9800', 'worktree.gamma=/x'));
  refused(ergon('set', 'CORE-9800', 'branch.gamma=feature/x'));
  assert.deepStrictEqual(state('CORE-9800').meta.repos, []);   // nothing was half applied
  ok(ergon('set', 'CORE-9800', 'repos=alpha,beta', 'branch.alpha=feature/a', 'worktree.beta=/x/beta', 'branch=feature/d'));
  refused(ergon('start', 'CORE-9800', 'implement', '--repo', 'gamma'));
  refused(ergon('pr', 'CORE-9800', 'gamma', 'https://github.com/o/gamma/pull/1', '1'));
  refused(ergon('pr', 'CORE-9800', 'gamma', 'https://github.com/o/gamma/pull/2', '2', '--followup'));
  ok(ergon('pr', 'CORE-9800', 'alpha', 'https://github.com/o/alpha/pull/3', '3'));
});

test('push refuses an untracked repo before anything else', () => {
  ok(ergon('init', 'CORE-9801')); refused(ergon('push', 'CORE-9801', 'gamma'));
  assert.doesNotMatch(ergon('push', 'CORE-9801', 'alpha').stderr, /not tracked/);   // tracked: it fails later, for lack of a worktree
});

test('reads are never refused, even for a run whose repo is no longer tracked', () => {
  ok(ergon('init', 'CORE-9802')); ok(ergon('set', 'CORE-9802', 'repos=alpha'));
  ok(ergon('pr', 'CORE-9802', 'alpha', 'https://github.com/o/alpha/pull/4', '4', '--followup'));
  setRepos(['beta']);
  try { for (const cmd of [['show', 'CORE-9802'], ['list'], ['followups', 'CORE-9802'], ['path', 'CORE-9802']]) ok(ergon(...cmd)); }
  finally { setRepos(['alpha', 'beta']); }
});

test('a finished run stays editable history, but a follow-up PR still needs a tracked repo', () => {
  ok(ergon('init', 'CORE-9803')); patch('CORE-9803', (s) => { s.status = 'done'; });
  ok(ergon('set', 'CORE-9803', 'repos=gamma', 'branch.gamma=x', 'worktree.gamma=/y'));
  refused(ergon('pr', 'CORE-9803', 'gamma', 'https://github.com/o/gamma/pull/9', '9', '--followup'));
  ok(ergon('pr', 'CORE-9803', 'alpha', 'https://github.com/o/alpha/pull/9', '9', '--followup'));
});

test('the list is read fresh on every command, and an override replaces it whole', () => {
  ok(ergon('init', 'CORE-9804'));
  setRepos(['gamma']); ok(ergon('set', 'CORE-9804', 'repos=gamma'));
  assert.match(ergon('set', 'CORE-9804', 'repos=alpha').stderr, /allowed: gamma/);
  setRepos(null); assert.match(ergon('set', 'CORE-9804', 'repos=alpha').stderr, /allowed: corelet-ta,.*corelet-alerts/);   // no override: the shipped defaults
  setRepos(['alpha', 'beta']);
});
