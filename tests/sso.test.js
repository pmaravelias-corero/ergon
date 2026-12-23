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

test('profile names are validated', () => {
  for (const ok of ['dev', 'prod.admin@corp', 'a_b-c']) assert.ok(sso.PROFILE_RE.test(ok), ok);
  for (const bad of ['', 'a b', 'x;rm -rf', '$(id)', 'a'.repeat(65), 'a/b']) assert.ok(!sso.PROFILE_RE.test(bad), bad);
});

test('listProfiles returns only profile names that have sso settings', () => {
  assert.deepStrictEqual(sso.listProfiles(cfgFile(CFG)), ['dev', 'prod.admin@corp']);
  assert.deepStrictEqual(sso.listProfiles(cfgFile('[default]\nsso_session = s\n')), ['default']);
  assert.deepStrictEqual(sso.listProfiles('/nonexistent/config'), []);
});

test('start uses a fixed argv, rejects unlisted profiles, runs one login at a time and tracks the process', () => {
  sso.reset();
  const config = cfgFile(CFG); const calls = []; const kids = [];
  const spawn = (cmd, args, o) => { calls.push([cmd, args, o]); const c = fake(); kids.push(c); return c; };
  for (const bad of ['nope', 'dev;id', '$(id)', 5]) assert.throws(() => sso.start({ profile: bad, spawn, config }), /unknown profile/);
  assert.strictEqual(calls.length, 0);
  let st = sso.start({ profile: 'dev', spawn, config });
  assert.deepStrictEqual(calls[0].slice(0, 2), ['aws', ['sso', 'login', '--no-browser', '--profile', 'dev']]); assert.strictEqual(calls[0][2].shell, false);
  assert.strictEqual(st.state, 'waiting');
  sso.start({ profile: 'prod.admin@corp', spawn, config }); assert.strictEqual(calls.length, 1, 'second request while waiting spawns nothing');
  kids[0].stdout.emit('data', OUT);
  st = sso.status(); assert.strictEqual(st.url, 'https://device.sso.eu-west-1.amazonaws.com/'); assert.strictEqual(st.code, 'QRST-9XYZ');
  kids[0].emit('close', 0);
  assert.strictEqual(sso.status().state, 'ok'); assert.ok(sso.status().finishedAt);
  sso.start({ spawn, config }); assert.deepStrictEqual(calls[1][1], ['sso', 'login', '--no-browser']);   // no profile, no flag
  kids[1].emit('close', 255); assert.strictEqual(sso.status().state, 'failed'); assert.match(sso.status().message, /255/);
  sso.start({ spawn, config }); const e = new Error('x'); e.code = 'ENOENT'; kids[2].emit('error', e);
  assert.match(sso.status().message, /not installed/);
  sso.reset();
});

test('start kills a login that outlives the timeout', async () => {
  sso.reset(); const kid = fake();
  sso.start({ spawn: () => kid, timeoutMs: 20 });
  await new Promise((r) => setTimeout(r, 60));
  assert.ok(kid.killed); assert.strictEqual(sso.status().state, 'failed'); assert.match(sso.status().message, /timed out/);
  sso.reset();
});
