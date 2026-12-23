// Run with: node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-set-'));
process.env.ERGON_HOME = HOME;
const S = require('../lib/settings');
test.after(() => fs.rmSync(HOME, { recursive: true, force: true }));
const { defaults } = S.readDefaults();
const userFile = path.join(HOME, 'config', 'settings.json');
const writeUser = (o, raw) => { fs.mkdirSync(path.dirname(userFile), { recursive: true }); fs.writeFileSync(userFile, raw !== undefined ? raw : JSON.stringify(o)); const t = new Date(Date.now() + writeUser.n++ * 2000); fs.utimesSync(userFile, t, t); };
writeUser.n = 1;

test('the shipped defaults validate against their own schema and carry exactly the old constants', () => {
  const r = S.compute(defaults, JSON.parse(JSON.stringify(defaults)));
  assert.deepStrictEqual(r.issues, []); assert.ok(Object.values(r.sources).every((x) => x === 'user'));
  assert.deepStrictEqual(r.values, defaults);
  assert.deepStrictEqual(defaults.verify.tiers, ['dev-tier', 'stage']);
  assert.deepStrictEqual([defaults.github.dependabot_badge_threshold, defaults.github.age_amber_days, defaults.github.age_red_days, defaults.github.cache_ttl_seconds, defaults.github.check_concurrency, defaults.github.auto_refresh_minutes], [5, 7, 14, 60, 6, 5]);
  assert.strictEqual(defaults.github.repos.length, 7); assert.deepStrictEqual(defaults.local_stack.skip_categories, ['docs-only', 'ci-config-only', 'no-runtime-change', 'needs-prod-only-infra']);
  assert.deepStrictEqual([defaults.dashboard.poll_seconds, defaults.dashboard.render_tick_seconds], [15, 30]);
});

test('merge: objects key by key, arrays and scalars replaced, provenance per leaf', () => {
  const r = S.compute(defaults, { github: { cache_ttl_seconds: 10, repos: ['only-one'], sections: { dependabot: { enabled: false } } }, verify: { tiers: ['a', 'b', 'c'] } });
  assert.deepStrictEqual(r.issues, []);
  assert.strictEqual(r.values.github.cache_ttl_seconds, 10); assert.deepStrictEqual(r.values.github.repos, ['only-one']);
  assert.strictEqual(r.values.github.sections.dependabot.enabled, false); assert.strictEqual(r.values.github.sections.dependabot.title, 'Dependabot');   // sibling kept
  assert.strictEqual(r.values.github.check_concurrency, 6); assert.deepStrictEqual(r.values.verify.tiers, ['a', 'b', 'c']);
  assert.deepStrictEqual([r.sources['github.cache_ttl_seconds'], r.sources['github.repos'], r.sources['github.sections.dependabot.enabled'], r.sources['github.sections.dependabot.title'], r.sources['github.check_concurrency']], ['user', 'user', 'user', 'default', 'default']);
});

test('unknown keys are ignored and reported; wrong types and out-of-range values fall back and are reported', () => {
  const r = S.compute(defaults, { nope: 1, github: { surprise: true, cache_ttl_seconds: 'soon', check_concurrency: 500, age_red_days: 1.5, repos: 'x', sections: 5 }, verify: { tiers: [] } });
  const by = Object.fromEntries(r.issues.map((i) => [i.path, i.problem]));
  assert.match(by.nope, /unknown/); assert.match(by['github.surprise'], /unknown/); assert.match(by['github.cache_ttl_seconds'], /whole number/); assert.match(by['github.check_concurrency'], /at most 20/);
  assert.match(by['github.age_red_days'], /whole number/); assert.match(by['github.repos'], /list/); assert.match(by['github.sections'], /object/); assert.match(by['verify.tiers'], /at least 1/);
  assert.strictEqual(r.values.github.cache_ttl_seconds, 60); assert.strictEqual(r.values.github.check_concurrency, 6); assert.deepStrictEqual(r.values.verify.tiers, ['dev-tier', 'stage']);
  assert.strictEqual(r.sources['github.cache_ttl_seconds'], 'default'); assert.ok(!('nope' in r.values));
});

test('secret-looking keys are refused with an issue and never reach the values', () => {
  const r = S.compute(defaults, { github: { token: 'ghp_abcdefghijklmnopqrstuv', cache_ttl_seconds: 5 }, password: 'x', deep: { client_secret: 1 } });
  const sec = r.issues.filter((i) => /secret-like/.test(i.problem)).map((i) => i.path).sort();
  assert.deepStrictEqual(sec, ['deep.client_secret', 'github.token', 'password']); assert.ok(r.issues.some((i) => i.path === 'deep' && /unknown/.test(i.problem))); assert.ok(!JSON.stringify(r).includes('ghp_abcdef')); assert.strictEqual(r.values.github.cache_ttl_seconds, 5);
});

test('effective() reads settings.json, reports invalid JSON, and follows edits without a restart', () => {
  fs.rmSync(userFile, { force: true });
  let e = S.effective(); assert.deepStrictEqual(e.issues, []); assert.strictEqual(e.paths.settingsExists, false); assert.strictEqual(e.values.github.cache_ttl_seconds, 60);
  assert.ok(!fs.existsSync(path.join(HOME, 'config')), 'reading settings creates nothing');
  writeUser({ github: { cache_ttl_seconds: 5 } }); e = S.effective(); assert.strictEqual(e.values.github.cache_ttl_seconds, 5); assert.strictEqual(e.sources['github.cache_ttl_seconds'], 'user'); assert.strictEqual(e.paths.settingsExists, true);
  writeUser({ github: { cache_ttl_seconds: 7 } }); assert.strictEqual(S.effective().values.github.cache_ttl_seconds, 7);
  writeUser(null, '{broken'); e = S.effective(); assert.strictEqual(e.values.github.cache_ttl_seconds, 60); assert.match(e.issues[0].problem, /invalid JSON/); assert.strictEqual(e.issues[0].path, 'settings.json');
  writeUser(null, '[1]'); assert.match(S.effective().issues[0].problem, /JSON object/);
  assert.strictEqual(S.get('github.org'), 'corero-eng');
  fs.rmSync(userFile, { force: true }); assert.strictEqual(S.effective().values.github.cache_ttl_seconds, 60);
});
