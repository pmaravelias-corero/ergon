// Run with: node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');
const sso = require('../lib/sso');

const OUT = `Attempting to automatically open the SSO authorization page in your default browser.
If the browser does not open or you wish to use a different device to authorize this request, open the following URL:

https://device.sso.eu-west-1.amazonaws.com/

Then enter the code:

QRST-9XYZ
`;
const NEW_OUT = `Browser will not be automatically opened.
Please visit the following URL:

https://oidc.us-east-1.amazonaws.com/authorize?response_type=code&client_id=abc

Alternatively, open https://device.sso.us-east-1.amazonaws.com/?user_code=ABCD-EFGH and enter the code ABCD-EFGH.
`;
const cfgFile = (text) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-sso-')); const f = path.join(d, 'config'); fs.writeFileSync(f, text); return f; };
const CFG = `[default]
region = eu-west-1

[profile dev]
sso_session = corp
sso_account_id = 111111111111
sso_role_name = Dev

[profile plain]
region = us-east-1
role_arn = arn:aws:iam::1:role/x

[profile prod.admin@corp]
sso_start_url = https://corp.awsapps.com/start

[sso-session corp]
sso_start_url = https://corp.awsapps.com/start
`;
const fake = () => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => { c.killed = true; }; return c; };

test('parseDeviceLogin reads the URL and code from no-browser output', () => {
  assert.deepStrictEqual(sso.parseDeviceLogin(OUT), { url: 'https://device.sso.eu-west-1.amazonaws.com/', code: 'QRST-9XYZ' });
  const n = sso.parseDeviceLogin(NEW_OUT);
  assert.strictEqual(n.url, 'https://device.sso.us-east-1.amazonaws.com/?user_code=ABCD-EFGH'); assert.strictEqual(n.code, 'ABCD-EFGH');
  assert.deepStrictEqual(sso.parseDeviceLogin('nothing yet'), { url: null, code: null });
  assert.strictEqual(sso.parseDeviceLogin('open http://evil.example/ now').url, null);   // https only
});

test('start runs a fixed command with no shell, one login at a time, and tracks the process', () => {
  sso.reset();
  const calls = []; const kids = [];
  const spawn = (cmd, args, o) => { calls.push([cmd, args, o]); const c = fake(); kids.push(c); return c; };
  let st = sso.start({ spawn });
  assert.deepStrictEqual(calls[0].slice(0, 2), ['aws', ['sso', 'login', '--no-browser']]); assert.strictEqual(calls[0][2].shell, false);
  assert.strictEqual(st.state, 'waiting');
  sso.start({ spawn }); assert.strictEqual(calls.length, 1, 'second request while waiting spawns nothing');
  kids[0].stdout.emit('data', OUT);
  st = sso.status(); assert.strictEqual(st.url, 'https://device.sso.eu-west-1.amazonaws.com/'); assert.strictEqual(st.code, 'QRST-9XYZ');
  kids[0].emit('close', 0);
  assert.strictEqual(sso.status().state, 'ok'); assert.ok(sso.status().finishedAt);
  sso.start({ spawn }); kids[1].emit('close', 255); assert.strictEqual(sso.status().state, 'failed'); assert.match(sso.status().message, /255/);
  sso.start({ spawn }); const e = new Error('x'); e.code = 'ENOENT'; kids[2].emit('error', e);
  assert.match(sso.status().message, /not installed/);
  sso.start({ spawn: () => { throw new Error('boom'); } }); assert.strictEqual(sso.status().state, 'failed');
  sso.reset();
});

test('the endpoint ignores any profile in the POST body', async () => {
  sso.reset();
  const env = { ...process.env, ERGON_HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-sso-')), PORT: '3952', PATH: fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-nopath-')) };
  const child = require('child_process').spawn(process.execPath, [path.join(__dirname, '..', 'dashboard', 'server.js')], { env, stdio: 'ignore' });
  try {
    let up = false; for (let i = 0; i < 50 && !up; i++) { try { await fetch('http://127.0.0.1:3952/api/sso'); up = true; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    assert.ok(up);
    const r = await fetch('http://127.0.0.1:3952/api/sso', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ profile: 'x;id --profile y' }) });
    const j = await r.json(); assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(Object.keys(j).sort(), ['code', 'finishedAt', 'message', 'startedAt', 'state', 'url']);
    assert.ok(!JSON.stringify(j).includes('profile'));
    const bad = await fetch('http://127.0.0.1:3952/api/sso', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' }, body: '{}' });
    assert.strictEqual(bad.status, 403);
  } finally { child.kill(); }
});

test('start kills a login that outlives the timeout', async () => {
  sso.reset(); const kid = fake();
  sso.start({ spawn: () => kid, timeoutMs: 20 });
  await new Promise((r) => setTimeout(r, 60));
  assert.ok(kid.killed); assert.strictEqual(sso.status().state, 'failed'); assert.match(sso.status().message, /timed out/);
  sso.reset();
});
