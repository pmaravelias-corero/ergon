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
const SETTINGS = path.join(HOME, 'settings.json'); fs.writeFileSync(SETTINGS, JSON.stringify({ github: { repos: ['demo', 'a', 'b'] } }));   // the repos these tests may work on
const env = { ...process.env, ERGON_HOME: HOME, ERGON_SETTINGS_FILE: SETTINGS, ERGON_SSH_SETUP: 'true' };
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

test('archive packs a finished run, keeps state.json, blocks edits, and unarchive restores it', () => {
  const key = 'CORE-9100', dir = path.join(HOME, 'runs', key);
  ok(ergon('init', key)); art(key, '00-ticket.md', '## Ticket\nhello\n'); fs.writeFileSync(path.join(dir, 'events.jsonl'), '{"t":"2026-01-01T00:00:00Z","level":"info","msg":"x"}\n');
  const setState = (f) => { const p = path.join(dir, 'state.json'), s = JSON.parse(fs.readFileSync(p, 'utf8')); f(s); fs.writeFileSync(p, JSON.stringify(s)); };
  fails(ergon('archive', key), /only done runs/);                                   // still running
  const old = new Date(Date.now() - 40 * 86400000).toISOString();
  setState((s) => { s.status = 'done'; s.updated = old; s.meta.followups = [{ repo: 'r', number: 1, state: 'open' }]; });
  fails(ergon('archive', key), /follow-up/);                                          // open follow-up blocks it
  setState((s) => { s.meta.followups = []; });
  assert.match(ergon('archive', '--older-than', '60', '--dry-run').stdout, /0 run\(s\)/);   // too young for 60 days
  assert.match(ergon('archive', '--older-than', '30', '--dry-run').stdout, /would archive CORE-9100/);
  assert.ok(fs.existsSync(path.join(dir, 'artifacts')), 'dry run deletes nothing');
  ok(ergon('archive', '--older-than', '30'));
  const s = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
  assert.strictEqual(s.archive.reason, 'auto'); assert.strictEqual(s.archive.days, 30); assert.strictEqual(s.updated, old, 'age must not restart');
  assert.ok(fs.existsSync(path.join(dir, 'archive.tar.gz'))); assert.ok(!fs.existsSync(path.join(dir, 'artifacts'))); assert.ok(!fs.existsSync(path.join(dir, 'events.jsonl')));
  fails(ergon('block', key, 'analyze', '--note', 'x'), /archived/);                  // edits refused
  ok(ergon('show', key));                                                              // reads allowed
  ok(ergon('unarchive', key));
  assert.strictEqual(fs.readFileSync(path.join(dir, 'artifacts', '00-ticket.md'), 'utf8'), '## Ticket\nhello\n');
  assert.ok(!fs.existsSync(path.join(dir, 'archive.tar.gz'))); assert.ok(!JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')).archive);
  ok(ergon('archive', key));                                                           // manual archive, any age
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')).archive.reason, 'manual');
});

test('set drop-pr forgets a repo (PR, worktree, repos entry) and refuses an unknown one', () => {
  ok(ergon('init', 'CORE-9101')); ok(ergon('set', 'CORE-9101', 'repos=a,b'));
  ok(ergon('pr', 'CORE-9101', 'a', 'https://github.com/o/a/pull/1', '1')); ok(ergon('pr', 'CORE-9101', 'b', 'https://github.com/o/b/pull/2', '2'));
  ok(ergon('set', 'CORE-9101', 'worktree.a=/x/a', 'worktree.b=/x/b'));
  ok(ergon('set', 'CORE-9101', 'drop-pr=b'));
  const m = JSON.parse(ergon('show', 'CORE-9101').stdout).meta;
  assert.deepStrictEqual(m.repos, ['a']); assert.deepStrictEqual(Object.keys(m.prs), ['a']); assert.deepStrictEqual(Object.keys(m.worktrees), ['a']);
  fails(ergon('set', 'CORE-9101', 'drop-pr=nope'), /not recorded/);
});

test('resolve closes a feedback stage that was left running', () => {
  ok(ergon('start', 'CORE-9101', 'feedback'));
  art('CORE-9101', '08-resolve.md', '## Jira\ntransitioned\n## Follow-ups\nnone\n');
  ok(ergon('done', 'CORE-9101', 'resolve', '--artifact', '08-resolve.md'));
  const s = JSON.parse(ergon('show', 'CORE-9101').stdout);
  assert.strictEqual(s.stages.feedback.status, 'done'); assert.strictEqual(s.stages.resolve.status, 'done');
});

const readState = (key) => JSON.parse(fs.readFileSync(path.join(HOME, 'runs', key, 'state.json'), 'utf8'));
const editState = (key, f) => { const p = path.join(HOME, 'runs', key, 'state.json'), s = readState(key); f(s); fs.writeFileSync(p, JSON.stringify(s)); };
const verifyDoc = '## Tiers\nall\n## Checks\nx\n## Jira\nnone\n';

test('verify is refused before resolve is done, and tier validates names and needs verify or resolve', () => {
  ok(ergon('init', 'CORE-9200'));
  fails(ergon('start', 'CORE-9200', 'verify'), /resolve/);
  fails(ergon('tier', 'CORE-9200', 'stage', 'verified'), /verify stage started or resolve done/);
  editState('CORE-9200', (s) => { s.stages.resolve.status = 'done'; });
  fails(ergon('tier', 'CORE-9200', 'qa', 'verified'), /tier must be one of/);
  fails(ergon('tier', 'CORE-9200', 'stage', 'great'), /tier status must be one of/);
  ok(ergon('tier', 'CORE-9200', 'stage', 'deployed', '--sha', 'abc1234', '--note', 'seen in gitops'));
  const t = readState('CORE-9200').meta.tiers.stage; assert.strictEqual(t.status, 'deployed'); assert.strictEqual(t.sha, 'abc1234'); assert.strictEqual(t.note, 'seen in gitops'); assert.ok(t.updated);
});

test('done verify needs every tier verified or not-applicable; the run is done only then', () => {
  const key = 'CORE-9201'; ok(ergon('init', key));
  editState(key, (s) => { for (const x of Object.keys(s.stages)) if (x !== 'verify') s.stages[x].status = 'done'; s.status = 'running'; });
  ok(ergon('start', key, 'verify'));
  assert.deepStrictEqual(Object.keys(readState(key).meta.tiers), ['dev-tier', 'stage']);
  art(key, '09-verify.md', verifyDoc);
  fails(ergon('done', key, 'verify', '--artifact', '09-verify.md'), /dev-tier, stage/);
  ok(ergon('tier', key, 'dev-tier', 'verified'));
  fails(ergon('done', key, 'verify', '--artifact', '09-verify.md'), /not yet: stage/);
  fails(ergon('tier', key, 'production', 'verified'), /tier must be one of/);
  assert.notStrictEqual(readState(key).status, 'done'); assert.strictEqual(readState(key).current, 'verify');
  editState(key, (s) => { s.meta.tiers.production = { status: 'pending' }; });   // a legacy production entry never blocks
  ok(ergon('tier', key, 'stage', 'not-applicable', '--note', 'flag off'));
  ok(ergon('done', key, 'verify', '--artifact', '09-verify.md'));
  assert.strictEqual(readState(key).status, 'done');
});

test('a state file from before the verify stage is migrated on load', () => {
  for (const [key, resolve, verify, status] of [['CORE-9202', 'done', 'done', 'done'], ['CORE-9203', 'pending', 'pending', 'running']]) {
    ok(ergon('init', key));
    editState(key, (s) => { delete s.stages.verify; s.stages.resolve.status = resolve; s.status = status; });
    const s = JSON.parse(ergon('show', key).stdout);
    assert.strictEqual(s.stages.verify.status, verify);
    if (verify === 'done') { assert.strictEqual(s.stages.verify.skipped, true); assert.match(s.stages.verify.summary, /predates the verify stage/); }
  }
  ok(ergon('progress', 'CORE-9202', 'resolve', 'x'));   // any save persists the migrated state
  assert.strictEqual(readState('CORE-9202').status, 'done'); assert.strictEqual(readState('CORE-9202').stages.verify.status, 'done');
});

test('set branch.<repo> is per repo and branch= stays the default; push checks the per-repo branch', () => {
  ok(ergon('init', 'CORE-9300')); ok(ergon('set', 'CORE-9300', 'branch=feature/default', 'branch.a=feature/a'));
  const m = readState('CORE-9300').meta; assert.strictEqual(m.branch, 'feature/default'); assert.deepStrictEqual(m.branches, { a: 'feature/a' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-br-')); const sh = (c, cwd) => spawnSync('bash', ['-c', c], { cwd, encoding: 'utf8' });
  sh('git init -q --bare origin.git && git clone -q origin.git wt 2>/dev/null', dir); const wt = path.join(dir, 'wt');
  sh('git config user.email t@t && git config user.name t && echo a>a && git add a && git commit -qm init && git branch -M main && git push -q origin main && git symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/main && git checkout -q -b feature/CORE-9301-two && echo b>b && git add b && git commit -qm work', wt);
  ok(ergon('init', 'CORE-9301')); ok(ergon('set', 'CORE-9301', 'repos=demo', 'branch=feature/other', `worktree.demo=${wt}`));
  fails(ergon('push', 'CORE-9301', 'demo', '--allow-untested', 'x'), /branch for demo is feature\/other/);   // the default does not match
  ok(ergon('set', 'CORE-9301', 'branch.demo=feature/CORE-9301-two'));                                          // the per-repo branch wins
  ok(ergon('push', 'CORE-9301', 'demo', '--allow-untested', 'x'));
  ok(ergon('set', 'CORE-9301', 'drop-pr=demo')); assert.ok(!readState('CORE-9301').meta.branches.demo);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('round is refused with an open PR or a running stage, and --allow-open keeps the PR in the history', () => {
  const key = 'CORE-9310'; ok(ergon('init', key)); ok(ergon('set', key, 'repos=a'));
  ok(ergon('pr', key, 'a', 'https://github.com/o/a/pull/1', '1'));
  fails(ergon('round', key), /open PRs: a #1/);
  editState(key, (s) => { s.stages.intake.status = 'running'; });
  fails(ergon('round', key, '--allow-open'), /still in progress: intake/);
  editState(key, (s) => { s.stages.intake.status = 'done'; });
  ok(ergon('round', key, '--allow-open', '--note', 'more'));
  const s = readState(key); assert.strictEqual(s.meta.rounds[0].prs.a.state, 'open'); assert.deepStrictEqual(s.meta.prs, {});
});

test('round archives artifacts, resets the current round and keeps ticket and requirements; a second round increments', () => {
  const key = 'CORE-9311'; ok(ergon('init', key, '--gates', 'plan')); ok(ergon('set', key, 'repos=a', 'branch=feature/x', 'branch.a=feature/xa'));
  for (const n of ['00-ticket.md', '01-requirements.md', '02-scope.md', '03-plan.md', '08-resolve.md']) art(key, n, 'text for ' + n + ' padding');
  ok(ergon('pr', key, 'a', 'https://github.com/o/a/pull/5', '5'));
  editState(key, (s) => {
    s.meta.worktrees.a = '/w/a'; s.meta.merged = true; s.meta.prs.a.state = 'merged'; s.meta.tiers = { stage: { status: 'verified' } };
    for (const x of ['intake', 'analyze', 'locate', 'plan', 'implement', 'test', 'pr', 'feedback', 'resolve', 'verify']) s.stages[x].status = 'done';
    s.stages.implement.by_repo = { a: { status: 'done' } }; s.stages.plan.attempts = 2; s.gates.plan.status = 'approved'; s.status = 'done';
  });
  ok(ergon('round', key, '--note', 'phase two'));
  const dir = path.join(HOME, 'runs', key, 'artifacts'), s = readState(key);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['00-ticket.md', '01-requirements.md', 'round-1']);
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, 'round-1')).sort(), ['02-scope.md', '03-plan.md', '08-resolve.md']);
  assert.strictEqual(s.meta.round, 2); assert.strictEqual(s.meta.merged, false); assert.deepStrictEqual([s.meta.prs, s.meta.followups, s.meta.worktrees, s.meta.branches], [{}, [], {}, {}]);
  assert.deepStrictEqual(s.meta.repos, ['a']); assert.ok(!s.meta.tiers);
  const h = s.meta.rounds[0]; assert.deepStrictEqual([h.round, h.note, h.branch, h.branches, h.worktrees, h.merged, h.prs.a.number], [1, 'phase two', 'feature/x', { a: 'feature/xa' }, { a: '/w/a' }, true, 5]);
  assert.deepStrictEqual(['intake', 'analyze'].map((x) => s.stages[x].status), ['done', 'done']);
  for (const x of ['locate', 'plan', 'implement', 'test', 'pr', 'feedback', 'resolve', 'verify']) assert.deepStrictEqual(s.stages[x], { status: 'pending', attempts: 0 });
  assert.strictEqual(s.gates.plan.status, 'required'); assert.strictEqual(s.status, 'running'); assert.strictEqual(s.current, 'locate');
  assert.match(fs.readFileSync(path.join(HOME, 'runs', key, 'events.jsonl'), 'utf8'), /round 2 started: phase two/);
  // resolve gates on the CURRENT round only: the old merged PR does not count, a new open one blocks, merging it opens the gate
  fails(ergon('start', key, 'resolve'), /all PRs merged/);
  art(key, '03-plan.md', 'second round plan text, long enough'); ok(ergon('round', key));
  assert.strictEqual(readState(key).meta.round, 3); assert.strictEqual(readState(key).meta.rounds.length, 2);
  assert.ok(fs.existsSync(path.join(dir, 'round-2', '03-plan.md')));
  editState(key, (s) => { s.meta.merged = true; }); ok(ergon('start', key, 'resolve'));
});

test('round works on a state file with no round or rounds fields, and an open follow-up in history blocks archive', () => {
  const key = 'CORE-9312'; ok(ergon('init', key));
  editState(key, (s) => { delete s.meta.round; delete s.meta.rounds; delete s.meta.branches; });
  ok(ergon('show', key)); ok(ergon('round', key));
  assert.strictEqual(readState(key).meta.round, 2);
  editState(key, (s) => { s.meta.rounds[0].followups = [{ repo: 'r', number: 1, state: 'open' }]; s.status = 'done'; });
  fails(ergon('archive', key), /follow-up/);
});
