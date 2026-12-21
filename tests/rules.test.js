// Run with: node --test tests/rules.test.js
// Covers the rules collector behind the dashboard's Rules tab, and keeps the real rule set honest.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { collect, parseMarkdown, checkRefs, ENFORCED } = require('../lib/rules');

test('parser keeps normative bullets and paragraphs, skips code, tables and plain prose', () => {
  const md = ['---', 'name: x', 'description: demo agent', '---', '# Title', 'Just some background text.', '', '- Never push the default branch.', '- A harmless note.',
    '- Run the thing and then',
    '  you must check the output.', '```', '- Never inside a fence', '```', '| Never | in a table |', '', 'Always rebase, never merge.'].join('\n');
  const { meta, items } = parseMarkdown(md);
  assert.strictEqual(meta.description, 'demo agent');
  assert.deepStrictEqual(items.map((i) => i.text), ['Never push the default branch.', 'Run the thing and then you must check the output.', 'Always rebase, never merge.']);
});

test('a user-rule tag on a heading or an item marks its rules, with the date', () => {
  const md = '## Test policy (user rule, 2026-12-21)\n- New features get tests.\n## Other\n- Do not guess (user decision, 2026-12-10).\n- Never skip a gate.\n';
  const { items } = parseMarkdown(md);
  assert.deepStrictEqual(items.map((i) => i.user && i.user.date), ['2026-12-21', '2026-12-10', null]);
  assert.strictEqual(parseMarkdown('- Remember to mark it `user rule, <date>` always.\n').items[0].user, null);   // a mention is not a tag
});

test('reference checks flag a missing command, agent and file but accept real ones', () => {
  const ctx = { root: path.join(__dirname, '..'), agents: new Set(['ergon-scout']), commands: new Set(['set']) };
  const bad = checkRefs('Run `ergon nope KEY`, ask ergon-ghost and read `profiles/missing.md`.', ctx);
  assert.strictEqual(bad.length, 3);
  assert.deepStrictEqual(checkRefs('Run `ergon set KEY`, ask ergon-scout and read `config/profiles.json`, `profiles/stacks/<repo>.md`.', ctx), []);
});

test('an enforced rule whose refusal vanished from bin/ergon is reported', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rules-'));
  try {
    fs.mkdirSync(path.join(root, 'bin')); fs.writeFileSync(path.join(root, 'bin', 'ergon'), '// nothing enforced here\n');
    const r = collect({ root, home: root, commands: null });
    const enforced = r.rules.filter((x) => x.kind === 'enforced');
    assert.strictEqual(enforced.length, ENFORCED.length);
    assert.ok(enforced.every((x) => !x.verified && x.issues.length));
    assert.strictEqual(r.problems.length, ENFORCED.length);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('the real rule set checks out: every enforced gate exists in the CLI and no rule names something missing', () => {
  const r = collect({ home: fs.mkdtempSync(path.join(os.tmpdir(), 'rules-home-')) });
  assert.deepStrictEqual(r.problems, [], r.problems.map((p) => `${p.source}:${p.line} ${p.msg}`).join('\n'));
  assert.ok(r.rules.filter((x) => x.kind === 'enforced').every((x) => x.verified && x.line > 0));
  assert.ok(r.summary.total > 50 && r.summary.user > 5);
});
