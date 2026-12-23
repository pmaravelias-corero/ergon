// Run with: node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-set-'));
process.env.ERGON_HOME = HOME; process.env.ERGON_SETTINGS_FILE = path.join(HOME, 'config', 'settings.json');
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
  assert.strictEqual(defaults.github.repos.length, 8); assert.ok(defaults.github.repos.includes('corelet-alerts')); assert.deepStrictEqual(defaults.projects, { root: '~/Projects', fetch_concurrency: 3, stale_fetch_hours: 24 }); assert.deepStrictEqual(defaults.local_stack.skip_categories, ['docs-only', 'ci-config-only', 'no-runtime-change', 'needs-prod-only-infra']);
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

// ---- the CLI reads its tiers and skip categories from the effective settings
const { spawnSync } = require('child_process');
const BIN = path.join(__dirname, '..', 'bin', 'ergon');
const cli = (...a) => spawnSync(process.execPath, [BIN, ...a], { encoding: 'utf8', env: { ...process.env, ERGON_HOME: HOME, ERGON_SSH_SETUP: 'true' } });
const state = (k) => JSON.parse(fs.readFileSync(path.join(HOME, 'runs', k, 'state.json'), 'utf8'));
const resolved = (k) => { assert.strictEqual(cli('init', k).status, 0); const p = path.join(HOME, 'runs', k, 'state.json'), s = state(k); for (const x of Object.keys(s.stages)) if (x !== 'verify') s.stages[x].status = 'done'; fs.writeFileSync(p, JSON.stringify(s)); };

test('ergon tier and verify follow verify.tiers: a third tier can be added, one can be removed', () => {
  fs.rmSync(userFile, { force: true });
  resolved('CORE-9700');
  assert.notStrictEqual(cli('tier', 'CORE-9700', 'production', 'verified').status, 0);          // not a default tier
  writeUser({ verify: { tiers: ['dev-tier', 'stage', 'production'] } });
  assert.strictEqual(cli('tier', 'CORE-9700', 'production', 'verified').status, 0);              // now it is
  assert.strictEqual(cli('start', 'CORE-9700', 'verify').status, 0);
  assert.deepStrictEqual(Object.keys(state('CORE-9700').meta.tiers).sort(), ['dev-tier', 'production', 'stage']);
  fs.mkdirSync(path.join(HOME, 'runs', 'CORE-9700', 'artifacts'), { recursive: true }); fs.writeFileSync(path.join(HOME, 'runs', 'CORE-9700', 'artifacts', '09-verify.md'), '## Tiers\nx\n## Checks\nx\n## Jira\nx\n');
  cli('tier', 'CORE-9700', 'dev-tier', 'verified');
  const r = cli('done', 'CORE-9700', 'verify', '--artifact', '09-verify.md'); assert.notStrictEqual(r.status, 0); assert.match(r.stderr, /not yet: stage/);
  writeUser({ verify: { tiers: ['dev-tier'] } });                                                  // removing tiers: stage no longer blocks
  assert.strictEqual(cli('done', 'CORE-9700', 'verify', '--artifact', '09-verify.md').status, 0);
  assert.notStrictEqual(cli('tier', 'CORE-9700', 'stage', 'verified').status, 0);
  fs.rmSync(userFile, { force: true });
});

test('local-stack skip categories come from settings', () => {
  writeUser({ github: { repos: ['demo'] }, local_stack: { skip_categories: ['docs-only', 'my-own'] } });
  assert.strictEqual(cli('init', 'CORE-9701').status, 0); cli('set', 'CORE-9701', 'repos=demo');
  fs.mkdirSync(path.join(HOME, 'runs', 'CORE-9701', 'artifacts'), { recursive: true });
  fs.writeFileSync(path.join(HOME, 'runs', 'CORE-9701', 'artifacts', '03-plan.md'), '## Approach\nx\n## Files to change\nx\n## Local stack\ndemo: NOT REQUIRED: my-own\n## Test plan\nx\n## Risks\nx\n');
  assert.strictEqual(cli('done', 'CORE-9701', 'plan', '--artifact', '03-plan.md').status, 0);
  writeUser({ github: { repos: ['demo'] }, local_stack: { skip_categories: ['docs-only'] } });
  assert.match(cli('done', 'CORE-9701', 'plan', '--artifact', '03-plan.md').stderr, /unknown skip category/);
  fs.rmSync(userFile, { force: true });
});

test('models: shipped choices validate, an invalid alias is reported and the default used, and the keys match agents/', () => {
  const m = defaults.models;
  assert.strictEqual(m.default, 'inherit');
  assert.deepStrictEqual(m.agents, { analyst: 'sonnet', scout: 'sonnet', planner: 'opus', implementer: 'sonnet', tester: 'sonnet', 'pr-opener': 'haiku', 'pr-handler': 'sonnet' });
  const files = fs.readdirSync(path.join(__dirname, '..', 'agents')).filter((f) => /^ergon-.*\.md$/.test(f)).map((f) => f.replace(/^ergon-|\.md$/g, '')).sort();
  assert.deepStrictEqual(Object.keys(m.agents).sort(), files); assert.deepStrictEqual(Object.keys(m.tasks).sort(), files);
  for (const v of Object.values(m.agents)) assert.ok(S.MODELS.includes(v));
  const r = S.compute(defaults, { models: { default: 'gpt', agents: { planner: 'haiku', scout: 'turbo' } } });
  assert.strictEqual(r.values.models.agents.planner, 'haiku'); assert.strictEqual(r.sources['models.agents.planner'], 'user');
  assert.strictEqual(r.values.models.agents.scout, 'sonnet'); assert.strictEqual(r.values.models.default, 'inherit');
  const by = Object.fromEntries(r.issues.map((i) => [i.path, i.problem]));
  assert.match(by['models.agents.scout'], /must be one of inherit, fable, opus, sonnet, haiku/); assert.match(by['models.default'], /must be one of/);
});

test('ergon model and models read the effective settings, accept the ergon- prefix, and reject unknown agents', () => {
  fs.rmSync(userFile, { force: true });
  assert.strictEqual(cli('model', 'planner').stdout.trim(), 'opus'); assert.strictEqual(cli('model', 'ergon-pr-opener').stdout.trim(), 'haiku');
  const bad = cli('model', 'nobody'); assert.notStrictEqual(bad.status, 0); assert.match(bad.stderr, /unknown agent "nobody" \(one of analyst, scout, planner/);
  assert.notStrictEqual(cli('model').status, 0);
  writeUser({ models: { agents: { planner: 'fable', scout: 'turbo' } } });
  assert.strictEqual(cli('model', 'planner').stdout.trim(), 'fable'); assert.strictEqual(cli('model', 'scout').stdout.trim(), 'sonnet');   // the invalid alias falls back to the default
  const t = cli('models').stdout; assert.match(t, /^agent\s+model\s+task\s+source/m); assert.match(t, /ergon-planner\s+fable\s+Write the implementation and test plan\s+user/); assert.match(t, /ergon-scout\s+sonnet\s+.*\s+default/); assert.match(t, /default \(agents without an entry\): inherit/);
  fs.rmSync(userFile, { force: true });
});

test('ergon start --model is validated, stored on the stage (and per repo), logged, and optional', () => {
  const key = 'CORE-9710'; assert.strictEqual(cli('init', key).status, 0); writeUser({ github: { repos: ['demo'] } });
  assert.strictEqual(cli('set', key, 'repos=demo').status, 0);
  assert.notStrictEqual(cli('start', key, 'analyze', '--model', 'gpt').status, 0); assert.match(cli('start', key, 'analyze', '--model', 'gpt').stderr, /--model must be one of inherit, fable, opus, sonnet, haiku/);
  assert.notStrictEqual(cli('start', key, 'analyze', '--model').status, 0);
  assert.strictEqual(cli('start', key, 'analyze', '--model', 'sonnet').status, 0); assert.strictEqual(state(key).stages.analyze.model, 'sonnet');
  assert.match(fs.readFileSync(path.join(HOME, 'runs', key, 'events.jsonl'), 'utf8'), /analyze started \(attempt 1\) \[model sonnet\]/);
  assert.strictEqual(cli('start', key, 'analyze').status, 0); assert.ok(!('model' in state(key).stages.analyze), 'a restart without --model clears it');
  assert.strictEqual(cli('start', key, 'locate').status, 0); assert.ok(!('model' in state(key).stages.locate));   // old flows keep working
  // per-repo stage: tester on one repo
  const p = path.join(HOME, 'runs', key, 'state.json'), s = state(key); s.gates = {}; s.stages.plan.status = 'done'; fs.writeFileSync(p, JSON.stringify(s));
  assert.strictEqual(cli('start', key, 'implement', '--repo', 'demo', '--model', 'opus').status, 0);
  assert.strictEqual(state(key).stages.implement.by_repo.demo.model, 'opus');
  fs.rmSync(userFile, { force: true });
});
