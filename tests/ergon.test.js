// Run with: node --test tests/
// Exercises the CLI gates in a scratch ERGON_HOME; no network, no real remotes.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const BIN = path.join(__dirname, '..', 'bin', 'ergon');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-test-'));
const env = { ...process.env, ERGON_HOME: HOME, ERGON_SSH_SETUP: 'true' };
const ergon = (...a) => spawnSync(process.execPath, [BIN, ...a], { encoding: 'utf8', env });
const ok = (r) => assert.strictEqual(r.status, 0, r.stderr + r.stdout);
const fails = (r, re) => { assert.notStrictEqual(r.status, 0, 'expected a refusal'); assert.match(r.stderr + r.stdout, re); };
const art = (key, name, text) => { const d = path.join(HOME, 'runs', key, 'artifacts'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, name), text); };
const plan = (stack) => `## Approach\nx\n## Files to change\nx\n${stack}## Test plan\nx\n## Risks\nx\n`;
const report = (integ, verdict = 'PASS') => `## Commands run\nx\n## Results\nx\n${integ}## Verdict\n${verdict}\n`;

test.after(() => fs.rmSync(HOME, { recursive: true, force: true }));

test('help lists three user commands and hides the rest behind --all', () => {
  const r = ergon(); ok(r);
  assert.match(r.stdout, /ergon open/); assert.match(r.stdout, /ergon list/); assert.doesNotMatch(r.stdout, /watch-pr/);
  assert.match(ergon('help', '--all').stdout, /watch-pr/);
});

test('plan must declare the local stack per repo, with a known skip category', () => {
  ok(ergon('init', 'CORE-9001')); ok(ergon('set', 'CORE-9001', 'repos=demo'));
  art('CORE-9001', '03-plan.md', plan('')); fails(ergon('done', 'CORE-9001', 'plan', '--artifact', '03-plan.md'), /Local stack/);
  art('CORE-9001', '03-plan.md', plan('## Local stack\ndemo: NOT REQUIRED: too slow\n')); fails(ergon('done', 'CORE-9001', 'plan', '--artifact', '03-plan.md'), /unknown skip category/);
  art('CORE-9001', '03-plan.md', plan('## Local stack\ndemo: REQUIRED\n')); ok(ergon('done', 'CORE-9001', 'plan', '--artifact', '03-plan.md'));
});

test('a PASS needs an Integration check and cannot skip a REQUIRED stack', () => {
  const pass = (n) => ergon('done', 'CORE-9001', 'test', '--repo', 'demo', '--artifact', n, '--verdict', 'PASS', '--tested-sha', 'abc');
  art('CORE-9001', 't1.md', report('')); fails(pass('t1.md'), /Integration check/);
  art('CORE-9001', 't2.md', report('## Integration check\nNOT RUN: docs-only\n')); fails(pass('t2.md'), /REQUIRED/);
  art('CORE-9001', 't3.md', report('## Integration check\nRUN\nevidence\n')); ok(pass('t3.md'));
  art('CORE-9001', 't4.md', report('', 'BLOCKED'));
  ok(ergon('done', 'CORE-9001', 'test', '--repo', 'demo', '--artifact', 't4.md', '--verdict', 'BLOCKED', '--tested-sha', 'abc'));
});

test('MANUAL passes a REQUIRED stack only with the recorded manual verification', () => {
  const pass = (n) => ergon('done', 'CORE-9001', 'test', '--repo', 'demo', '--artifact', n, '--verdict', 'PASS', '--tested-sha', 'abc');
  art('CORE-9001', 't5.md', report('## Integration check\nMANUAL: verified by the user\n')); fails(pass('t5.md'), /manual verification/);
  art('CORE-9001', '05-manual-verification-demo.md', 'The user said: checked by hand.\n'); ok(pass('t5.md'));
});

test('a skip is allowed only when the plan allows it', () => {
  ok(ergon('init', 'CORE-9002')); ok(ergon('set', 'CORE-9002', 'repos=demo'));
  art('CORE-9002', '03-plan.md', plan('## Local stack\ndemo: NOT REQUIRED: docs-only\n')); ok(ergon('done', 'CORE-9002', 'plan', '--artifact', '03-plan.md'));
  art('CORE-9002', 't.md', report('## Integration check\nNOT RUN: docs-only\n'));
  ok(ergon('done', 'CORE-9002', 'test', '--repo', 'demo', '--artifact', 't.md', '--verdict', 'PASS', '--tested-sha', 'abc'));
});

test('follow-up PRs attach to a finished run and duplicates are refused', () => {
  const args = ['pr', 'CORE-9001', 'demo', 'https://github.com/o/r/pull/7', '7', '--followup', '--note', 'why'];
  ok(ergon(...args)); fails(ergon(...args), /already recorded/);
  const f = JSON.parse(ergon('followups', 'CORE-9001').stdout); assert.strictEqual(f.length, 1); assert.strictEqual(f[0].slug, 'o/r');
});

test('push refuses the default branch, an untested HEAD and a dirty tree, and pushes a tested HEAD', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-push-')); const g = (...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
  const sh = (c) => spawnSync('bash', ['-c', c], { cwd: dir, encoding: 'utf8' });
  sh(`git init -q --bare origin.git && git clone -q origin.git wt 2>/dev/null`); const wt = path.join(dir, 'wt');
  const w = (c) => spawnSync('bash', ['-c', c], { cwd: wt, encoding: 'utf8' });
  w(`git config user.email t@t && git config user.name t && echo a>a && git add a && git commit -qm init && git branch -M main && git push -q origin main && git symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main && git checkout -q -b feature/CORE-9003-x && echo b>b && git add b && git commit -qm work`);
  ok(ergon('init', 'CORE-9003')); ok(ergon('set', 'CORE-9003', 'repos=demo', 'branch=feature/CORE-9003-x', 'base=main', `worktree.demo=${wt}`));
  fails(ergon('push', 'CORE-9003', 'demo'), /not the tested commit/);
  fails(ergon('push', 'CORE-9003', 'demo', '--allow-untested'), /not the tested commit/);   // a reason is mandatory
  w('echo c>>b'); fails(ergon('push', 'CORE-9003', 'demo', '--allow-untested', 'x'), /uncommitted/); w('git checkout -q -- b');
  ok(ergon('push', 'CORE-9003', 'demo', '--allow-untested', 'docs-only round'));
  assert.match(sh('git --git-dir=origin.git branch --list').stdout, /feature\/CORE-9003-x/);
  w('git checkout -q main'); fails(ergon('push', 'CORE-9003', 'demo', '--allow-untested', 'x'), /default branch/);
  fs.rmSync(dir, { recursive: true, force: true });
});
