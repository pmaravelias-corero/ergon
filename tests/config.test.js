// Run with: node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-cfg-'));
process.env.ERGON_HOME = HOME;
const c = require('../lib/config');
const mode = (p) => fs.statSync(p).mode & 0o777;
test.after(() => fs.rmSync(HOME, { recursive: true, force: true }));

test('the config dir is created on demand with mode 0700 and repaired when looser', () => {
  assert.ok(!fs.existsSync(path.join(HOME, 'config')));
  const d = c.configDir(); assert.strictEqual(d, path.join(HOME, 'config')); assert.strictEqual(mode(d), 0o700);
  fs.chmodSync(d, 0o755); c.configDir(); assert.strictEqual(mode(d), 0o700);
});

test('a symlinked config dir is refused, never followed', () => {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-cfg2-')), out = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-out-'));
  fs.symlinkSync(out, path.join(h, 'config')); const was = process.env.ERGON_HOME; process.env.ERGON_HOME = h;
  try { assert.throws(() => c.configDir(), /plain directory/); assert.throws(() => c.writeSecret('x', 'y')); assert.deepStrictEqual(fs.readdirSync(out), []); }
  finally { process.env.ERGON_HOME = was; fs.rmSync(h, { recursive: true, force: true }); fs.rmSync(out, { recursive: true, force: true }); }
});

test('secret names are validated so callers cannot escape the directory', () => {
  for (const bad of ['../x', 'a/b', '', '.', '..', '.hidden', 'A', 'x'.repeat(65), 'a\\b', null, 5]) {
    assert.throws(() => c.writeSecret(bad, 'v'), /bad config name/, String(bad)); assert.throws(() => c.readSecret(bad), /bad config name/); assert.throws(() => c.hasSecret(bad), /bad config name/);
  }
  for (const good of ['github-token', 'a', 'x.y_z-1']) assert.doesNotThrow(() => c.hasSecret(good));
});

test('secrets: atomic write at 0600, read, has, overwrite, remove, no temp files left', () => {
  assert.strictEqual(c.readSecret('github-token'), null); assert.strictEqual(c.hasSecret('github-token'), false);
  c.writeSecret('github-token', 'one'); const f = path.join(HOME, 'config', 'github-token');
  assert.strictEqual(mode(f), 0o600); assert.strictEqual(c.readSecret('github-token'), 'one'); assert.ok(c.hasSecret('github-token'));
  c.writeSecret('github-token', 'two'); assert.strictEqual(c.readSecret('github-token'), 'two'); assert.strictEqual(mode(f), 0o600);
  assert.deepStrictEqual(fs.readdirSync(path.join(HOME, 'config')).filter((n) => n.endsWith('.tmp')), []);
  c.removeSecret('github-token'); assert.ok(!fs.existsSync(f)); assert.strictEqual(c.hasSecret('github-token'), false); c.removeSecret('github-token');   // removing twice is fine
  assert.throws(() => c.writeSecret('empty', ''), /empty/);
});

test('a legacy loose file in ERGON_HOME is moved into the user config once', () => {
  const old = path.join(HOME, 'old-secret'); fs.writeFileSync(old, 'legacy\n');
  assert.strictEqual(c.adoptLegacySecret('legacy-one', old), true);
  assert.ok(!fs.existsSync(old)); assert.strictEqual(c.readSecret('legacy-one').trim(), 'legacy'); assert.strictEqual(mode(path.join(HOME, 'config', 'legacy-one')), 0o600);
  assert.strictEqual(c.adoptLegacySecret('legacy-one', old), false);   // nothing left to move
  fs.writeFileSync(old, 'stale'); c.adoptLegacySecret('legacy-one', old); assert.strictEqual(c.readSecret('legacy-one').trim(), 'legacy', 'an existing secret wins'); assert.ok(!fs.existsSync(old));
});

test('settings: round trip keeps unknown keys, tolerates absent or invalid JSON, mode 0600', () => {
  const f = path.join(HOME, 'config', 'settings.json'); fs.rmSync(f, { force: true });
  assert.deepStrictEqual(c.readSettings(), {});
  assert.deepStrictEqual(c.writeSettings({ a: 1, future: { x: true } }), { a: 1, future: { x: true } }); assert.strictEqual(mode(f), 0o600);
  assert.deepStrictEqual(c.writeSettings({ a: 2 }), { a: 2, future: { x: true } }); assert.deepStrictEqual(c.readSettings(), { a: 2, future: { x: true } });
  fs.writeFileSync(f, '{not json'); assert.deepStrictEqual(c.readSettings(), {});
  fs.writeFileSync(f, '[1,2]'); assert.deepStrictEqual(c.readSettings(), {});
  assert.deepStrictEqual(c.writeSettings({ b: 1 }), { b: 1 });
});

test('the config dir is not a run, is skipped by `ergon list`, and is outside every run directory', () => {
  const { spawnSync } = require('child_process'); c.writeSecret('x', 'y');
  fs.mkdirSync(path.join(HOME, 'runs'), { recursive: true });
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'ergon'), 'list'], { encoding: 'utf8', env: { ...process.env, ERGON_HOME: HOME } });
  assert.strictEqual(r.status, 0); assert.strictEqual(r.stdout.trim(), '');
  assert.ok(!path.join(HOME, 'config').startsWith(path.join(HOME, 'runs')));
});
