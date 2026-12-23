// AWS SSO login for the dashboard button. Pure helpers plus one tracked `aws sso login --no-browser` process.
// Only profile names are ever read from ~/.aws/config; credentials files and config values are never read or shown.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const PROFILE_RE = /^[A-Za-z0-9_.@-]{1,64}$/;
const TIMEOUT_MS = 5 * 60 * 1000;
const configPath = () => process.env.AWS_CONFIG_FILE || path.join(os.homedir(), '.aws', 'config');

// Profile sections (`[profile X]`, or `[default]`) that carry sso_ settings. Names only.
function listProfiles(file = configPath()) {
  let text; try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const out = []; let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const h = line.match(/^\[\s*(?:profile\s+)?([^\]\s]+)\s*\]$/);
    if (h) { const isProfile = /^\[\s*profile\s/.test(line) || h[1] === 'default'; cur = isProfile && PROFILE_RE.test(h[1]) ? { name: h[1], sso: false } : null; if (cur) out.push(cur); continue; }
    if (line.startsWith('[')) { cur = null; continue; }
    if (cur && /^sso_[a-z_]+\s*=/.test(line)) cur.sso = true;
  }
  return [...new Set(out.filter((p) => p.sso).map((p) => p.name))];
}

// Pull the verification URL and user code out of `aws sso login --no-browser` output.
function parseDeviceLogin(text) {
  text = String(text || '');
  const urls = (text.match(/https:\/\/[^\s"'<>]+/g) || []).map((u) => u.replace(/[.,;:)\]]+$/, ''));
  const url = urls.find((u) => /device/i.test(u)) || urls[0] || null;
  const code = (text.match(/^\s*([A-Z0-9]{4}-[A-Z0-9]{4})\s*$/m) || text.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/) || [])[1] || null;
  return { url, code };
}

const fresh = () => ({ state: 'idle', url: null, code: null, startedAt: null, finishedAt: null, message: '' });
let current = fresh(), child = null;
const status = () => ({ ...current });

// Start one login. A second request while one is waiting returns the current state. `spawn` is injectable for tests.
function start({ profile, spawn = cp.spawn, config, timeoutMs = TIMEOUT_MS } = {}) {
  if (current.state === 'waiting') return status();
  const args = ['sso', 'login', '--no-browser'];
  if (profile !== undefined && profile !== null && profile !== '') {
    if (typeof profile !== 'string' || !PROFILE_RE.test(profile) || !listProfiles(config).includes(profile)) { const e = new Error('unknown profile'); e.code = 'BAD_PROFILE'; throw e; }
    args.push('--profile', profile);
  }
  current = { ...fresh(), state: 'waiting', startedAt: new Date().toISOString() };
  const mine = current; let buf = '', over = false;
  const finish = (state, message) => { if (over) return; over = true; clearTimeout(timer); child = null; Object.assign(mine, { state, message, finishedAt: new Date().toISOString() }); };
  let proc;
  try { proc = spawn('aws', args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false }); }
  catch { finish('failed', 'could not start the aws CLI'); return status(); }
  child = proc;
  const timer = setTimeout(() => { try { proc.kill(); } catch { /* gone */ } finish('failed', 'timed out after 5 minutes'); }, timeoutMs);
  if (timer.unref) timer.unref();
  const onData = (d) => { buf = (buf + d).slice(-8000); const p = parseDeviceLogin(buf); if (p.url) mine.url = p.url; if (p.code) mine.code = p.code; };
  if (proc.stdout) proc.stdout.on('data', onData);
  if (proc.stderr) proc.stderr.on('data', onData);
  proc.on('error', (e) => finish('failed', e && e.code === 'ENOENT' ? 'the aws CLI is not installed or not on PATH' : 'could not run the aws CLI'));
  proc.on('close', (code) => finish(code === 0 ? 'ok' : 'failed', code === 0 ? 'signed in' : `login failed or was cancelled (exit code ${code})`));
  return status();
}

function reset() { if (child) { try { child.kill(); } catch { /* gone */ } } child = null; current = fresh(); }

module.exports = { PROFILE_RE, listProfiles, parseDeviceLogin, start, status, reset };
