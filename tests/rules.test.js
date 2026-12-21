// Run with: node --test tests/rules.test.js
// Covers the rule registry (rules/*.md), its validation, the generated blocks, and keeps the real rule set honest.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { collect, loadRegistry, syncRules, parseFrontmatter, parseMarkdown, checkRefs, scaffold } = require('../lib/rules');

const REAL = path.join(__dirname, '..');
const BIN = path.join(REAL, 'bin', 'ergon');
// A throwaway repo layout: one agent, the skill, a CLI with one refusal message, and the given rule files.
function fixture(rules, { skill = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-'));
  fs.mkdirSync(path.join(root, 'rules')); fs.mkdirSync(path.join(root, 'bin')); fs.mkdirSync(path.join(root, 'agents')); fs.mkdirSync(path.join(root, 'skills', 'ergon'), { recursive: true });
  fs.writeFileSync(path.join(root, 'bin', 'ergon'), "die('refusing to do the forbidden thing');\n");
  fs.writeFileSync(path.join(root, 'agents', 'ergon-planner.md'), '---\nname: ergon-planner\n---\nIntro.\n\n<!-- rules:begin planner -->\n<!-- rules:end -->\n');
  if (skill) fs.writeFileSync(path.join(root, 'skills', 'ergon', 'SKILL.md'), '# Skill\n\n<!-- rules:begin orchestrator -->\n<!-- rules:end -->\n');
  for (const [id, text] of Object.entries(rules)) fs.writeFileSync(path.join(root, 'rules', `${id}.md`), text);
  return root;
}
const good = (extra = '', scope = 'orchestrator, planner') => `---\ntitle: A rule\nsummary: Does a thing.\nscope: ${scope}\ntopics: git\norigin: user 2026-12-21\n${extra}---\nDo the thing, never the other thing.\n`;
const rm = (root) => fs.rmSync(root, { recursive: true, force: true });

test('frontmatter is parsed and a missing block falls back to the whole text as body', () => {
  const { meta, body } = parseFrontmatter('---\ntitle: T: with colon\nscope: a, b\n---\nBody text.\n');
  assert.strictEqual(meta.title, 'T: with colon'); assert.strictEqual(meta.scope, 'a, b'); assert.strictEqual(body, 'Body text.');
  assert.strictEqual(parseFrontmatter('no frontmatter').body, 'no frontmatter');
});

test('validation reports missing fields, unknown scope or topic, bad origin, em dashes and vanished gates', () => {
  const root = fixture({
    'missing-bits': '---\ntitle: X\n---\nbody\n',
    'bad-values': '---\ntitle: X\nsummary: y\nscope: nobody\ntopics: nonsense\norigin: someone\n---\nbody\n',
    'dash': good().replace('Do the thing', 'Do the thing \u2014 now'),
    'gone-gate': good('enforced_by: a refusal that no longer exists\n', 'cli'),
    'fine-gate': good('enforced_by: refusing to do the forbidden thing\n', 'cli'),
  });
  try {
    const { rules, errors } = loadRegistry(root); const by = (id) => errors.filter((e) => e.id === id).map((e) => e.msg).join(' | ');
    assert.match(by('missing-bits'), /missing "summary"/); assert.match(by('missing-bits'), /missing "scope"/);
    assert.match(by('bad-values'), /unknown scope "nobody"/); assert.match(by('bad-values'), /unknown topic "nonsense"/); assert.match(by('bad-values'), /origin must be/);
    assert.match(by('dash'), /em dash/); assert.match(by('gone-gate'), /not found in bin\/ergon/); assert.strictEqual(by('fine-gate'), '');
    assert.strictEqual(rules.find((r) => r.id === 'fine-gate').kind, 'enforced'); assert.ok(rules.find((r) => r.id === 'fine-gate').line > 0);
  } finally { rm(root); }
});

test('sync writes each rule into the files whose scope it matches, is idempotent, and check detects drift', () => {
  const root = fixture({ 'only-planner': good('', 'planner'), 'everyone': good('', 'all').replace('A rule', 'For all'), 'for-skill': good('', 'orchestrator').replace('A rule', 'For skill') });
  try {
    const r1 = syncRules(root); assert.deepStrictEqual(r1.errors, []); assert.strictEqual(r1.changed.length, 2);
    const planner = fs.readFileSync(path.join(root, 'agents', 'ergon-planner.md'), 'utf8'), skill = fs.readFileSync(path.join(root, 'skills', 'ergon', 'SKILL.md'), 'utf8');
    assert.match(planner, /\(`only-planner`\)/); assert.match(planner, /\(`everyone`\)/); assert.doesNotMatch(planner, /\(`for-skill`\)/);
    assert.match(skill, /\(`for-skill`\)/); assert.match(skill, /\(`everyone`\)/); assert.doesNotMatch(skill, /\(`only-planner`\)/); assert.match(skill, /### Git and branches/);
    assert.strictEqual(syncRules(root).changed.length, 0);                                    // idempotent
    fs.writeFileSync(path.join(root, 'rules', 'everyone.md'), good('', 'all').replace('the thing', 'something new'));
    assert.deepStrictEqual(syncRules(root, { check: true }).changed.sort(), ['agents/ergon-planner.md', 'skills/ergon/SKILL.md']);   // drift found, nothing written
    assert.match(fs.readFileSync(path.join(root, 'agents', 'ergon-planner.md'), 'utf8'), /Do the thing/);
    assert.ok(collect({ root, home: root, commands: null }).problems.some((p) => /out of date/.test(p.msg)));
  } finally { rm(root); }
});

test('a target file without markers is reported, and scaffold creates a valid starting file', () => {
  const root = fixture({}, { skill: false });
  try {
    fs.writeFileSync(path.join(root, 'skills', 'ergon', 'SKILL.md'), '# Skill without markers\n');
    assert.deepStrictEqual(syncRules(root).missing, ['skills/ergon/SKILL.md']);
    const f = scaffold(root, 'new-rule', { title: 'Brand new', scope: 'planner', topics: 'git' });
    assert.match(fs.readFileSync(f, 'utf8'), /title: Brand new/); assert.throws(() => scaffold(root, 'new-rule'), /already exists/); assert.throws(() => scaffold(root, 'Bad Id'), /lowercase/);
    assert.deepStrictEqual(loadRegistry(root).errors, []);
  } finally { rm(root); }
});

test('reference checks flag a missing command, agent and file but accept real ones', () => {
  const ctx = { root: REAL, agents: new Set(['ergon-scout']), commands: new Set(['set']) };
  assert.strictEqual(checkRefs('Run `ergon nope KEY`, ask ergon-ghost and read `profiles/missing.md`.', ctx).length, 3);
  assert.deepStrictEqual(checkRefs('Run `ergon set KEY`, ask ergon-scout and read `config/profiles.json`, `profiles/stacks/<repo>.md`.', ctx), []);
});

test('prose detection still finds rule-like text outside the generated blocks and ignores the blocks', () => {
  const { items } = parseMarkdown('## Test policy (user rule, 2026-12-21)\n- New features get tests.\n- Do not guess (user decision, 2026-12-10).\n');
  assert.deepStrictEqual(items.map((i) => i.user && i.user.date), ['2026-12-21', '2026-12-10']);
  const root = fixture({ r1: good('', 'planner') });
  try {
    syncRules(root); fs.appendFileSync(path.join(root, 'agents', 'ergon-planner.md'), '\nNever do this by hand.\n');
    const prose = collect({ root, home: root, commands: null }).rules.filter((r) => r.unstructured);
    assert.deepStrictEqual(prose.map((r) => r.description), ['Never do this by hand.']);
  } finally { rm(root); }
});

test('the real registry checks out: valid files, every gate in the CLI, every block in sync, no dangling references', () => {
  const r = collect({ home: fs.mkdtempSync(path.join(os.tmpdir(), 'rules-home-')) });
  assert.deepStrictEqual(r.problems, [], r.problems.map((p) => `${p.source}:${p.line} ${p.msg}`).join('\n'));
  const reg = r.rules.filter((x) => !x.unstructured);
  assert.ok(reg.length > 60 && reg.filter((x) => x.kind === 'enforced').length >= 16 && reg.every((x) => x.kind !== 'enforced' || (x.verified && x.line > 0)));
  for (const t of r.scopes.filter((s) => !['all', 'cli'].includes(s))) assert.ok(reg.some((x) => x.scope.includes(t) || x.scope.includes('all')), `no rule applies to ${t}`);
});

test('ergon rules check passes on the repo, and list and show work', () => {
  const run = (...a) => spawnSync(process.execPath, [BIN, 'rules', ...a], { encoding: 'utf8' });
  assert.strictEqual(run('check').status, 0, run('check').stderr);
  assert.match(run('list').stdout, /^push-via-ergon\t/m); assert.match(run('show', 'push-via-ergon').stdout, /ergon push KEY REPO/);
  assert.notStrictEqual(run('show', 'no-such-rule').status, 0);
});
