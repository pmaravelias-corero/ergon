// AWS SSO login for the dashboard button. Pure helpers plus one tracked `aws sso login --no-browser` process.
// The command is fixed (no profile argument); aws uses its default or the AWS_PROFILE of this process. No credentials are read.
'use strict';
const cp = require('child_process');

const TIMEOUT_MS = 5 * 60 * 1000;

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
function start({ spawn = cp.spawn, timeoutMs = TIMEOUT_MS } = {}) {
  if (current.state === 'waiting') return status();
  const args = ['sso', 'login', '--no-browser'];
  current = { ...fresh(), state: 'waiting', startedAt: new Date().toISOString() };
  const mine = current; let buf = '', over = false, timer;
  const finish = (state, message) => { if (over) return; over = true; clearTimeout(timer); child = null; Object.assign(mine, { state, message, finishedAt: new Date().toISOString() }); };
  let proc;
  try { proc = spawn('aws', args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false }); }
  catch { finish('failed', 'could not start the aws CLI'); return status(); }
  child = proc;
  timer = setTimeout(() => { try { proc.kill(); } catch { /* gone */ } finish('failed', 'timed out after 5 minutes'); }, timeoutMs);
  if (timer.unref) timer.unref();
  const onData = (d) => { buf = (buf + d).slice(-8000); const p = parseDeviceLogin(buf); if (p.url) mine.url = p.url; if (p.code) mine.code = p.code; };
  if (proc.stdout) proc.stdout.on('data', onData);
  if (proc.stderr) proc.stderr.on('data', onData);
  proc.on('error', (e) => finish('failed', e && e.code === 'ENOENT' ? 'the aws CLI is not installed or not on PATH' : 'could not run the aws CLI'));
  proc.on('close', (code) => finish(code === 0 ? 'ok' : 'failed', code === 0 ? 'signed in' : `login failed or was cancelled (exit code ${code})`));
  return status();
}

function reset() { if (child) { try { child.kill(); } catch { /* gone */ } } child = null; current = fresh(); }

module.exports = { parseDeviceLogin, start, status, reset };
