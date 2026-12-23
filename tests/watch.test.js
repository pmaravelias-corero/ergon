// `ergon watch` (all open runs) and the merge handling, with a fake `gh` on PATH: no network.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const BIN = path.join(__dirname, '..', 'bin', 'ergon');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-watch-'));
const BINDIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ergon-fakegh-'));
// The fake gh answers `pr view` with the state in $FAKE_STATE (per PR number via FAKE_STATE_<n> if set) and everything else with [].
fs.writeFileSync(path.join(BINDIR, 'gh'), `#!/bin/sh
if [ "$1" = "pr" ]; then
  n="$3"; eval "st=\\$FAKE_STATE_$n"; [ -z "$st" ] && st="$FAKE_STATE"
  eval "ck=\\$FAKE_CHECK_$n"; roll="[]"; [ -n "$ck" ] && roll="[{\\"name\\":\\"build\\",\\"conclusion\\":\\"$ck\\"}]"
  echo "{\\"state\\":\\"$st\\",\\"reviewDecision\\":\\"APPROVED\\",\\"statusCheckRollup\\":$roll}"
elif [ "$1" = "api" ]; then
  # FAKE_IC_<n>=1 gives PR <n> one issue comment from a human (id 9<n>)
  n=$(echo "$2" | sed -n 's#.*issues/\\([0-9]*\\)/comments#\\1#p'); eval "ic=\\$FAKE_IC_$n"
  if [ -n "$n" ] && [ -n "$ic" ]; then echo "[{\\"id\\":9$n,\\"updated_at\\":\\"t\\",\\"user\\":{\\"login\\":\\"alice\\"},\\"body\\":\\"please change\\"}]"; else echo "[]"; fi
else
  echo "[]"
fi
`, { mode: 0o755 });
const SETTINGS = path.join(HOME, 'settings.json'); fs.writeFileSync(SETTINGS, JSON.stringify({ github: { repos: ['demo'] } }));
const env = (extra = {}) => ({ ...process.env, PATH: `${BINDIR}:${process.env.PATH}`, ERGON_HOME: HOME, ERGON_SETTINGS_FILE: SETTINGS, ERGON_SSH_SETUP: 'true', ERGON_NOTIFY: 'log', ...extra });
const ergon = (args, extra) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env: env(extra) });
const ok = (r) => assert.strictEqual(r.status, 0, r.stderr + r.stdout);
const state = (k) => JSON.parse(ergon(['show', k]).stdout);
const mkRun = (key, num) => {
  ok(ergon(['init', key])); ok(ergon(['set', key, 'repos=demo']));
  ok(ergon(['pr', key, 'demo', `https://github.com/o/r/pull/${num}`, String(num)]));
  const f = path.join(HOME, 'runs', key, 'state.json'); const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  Object.assign(j.meta.prs.demo, { host: 'github', slug: 'o/r' }); fs.writeFileSync(f, JSON.stringify(j)); // no real repo here to detect it from
  ok(ergon(['start', key, 'feedback']));
};
test.after(() => { fs.rmSync(HOME, { recursive: true, force: true }); fs.rmSync(BINDIR, { recursive: true, force: true }); });

test('watch with nothing open says so and exits', () => {
  const r = ergon(['watch', '--timeout', '2', '--interval', '1'], { FAKE_STATE: 'OPEN' });
  ok(r); assert.strictEqual(JSON.parse(r.stdout).reason, 'nothing_to_watch');
});

test('watch records a merge, closes the feedback stage and toasts with the dashboard link', () => {
  mkRun('CORE-9501', 501);
  const r = ergon(['watch', '--timeout', '5', '--interval', '1'], { FAKE_STATE: 'MERGED' });
  ok(r);
  const out = JSON.parse(r.stdout.split('\n').filter((l) => l.startsWith('{')).pop());
  assert.deepStrictEqual(out.events.map((e) => [e.key, e.reason]), [['CORE-9501', 'merged']]);
  assert.match(r.stdout, /NOTIFY \| Ergon: CORE-9501 \| All PRs merged \| http:\/\/localhost:3040\/#\/runs\/CORE-9501/);
  const s = state('CORE-9501');
  assert.strictEqual(s.meta.merged, true);
  assert.strictEqual(s.stages.feedback.status, 'done'); assert.strictEqual(s.stages.feedback.artifact, '07-feedback-merged.md');
  assert.strictEqual(s.stages.resolve.status, 'pending');
  assert.ok(fs.existsSync(path.join(HOME, 'runs', 'CORE-9501', 'artifacts', '07-feedback-merged.md')));
  ok(ergon(['start', 'CORE-9501', 'resolve'])); // the gate now opens
});

test('watch reports several runs at once and ignores one that is still open', () => {
  mkRun('CORE-9502', 502); mkRun('CORE-9503', 503); mkRun('CORE-9504', 504);
  const r = ergon(['watch', '--timeout', '5', '--interval', '1'], { FAKE_STATE: 'OPEN', FAKE_STATE_502: 'MERGED', FAKE_STATE_503: 'MERGED' });
  ok(r);
  const out = JSON.parse(r.stdout.split('\n').filter((l) => l.startsWith('{')).pop());
  assert.deepStrictEqual(out.events.map((e) => e.key).sort(), ['CORE-9502', 'CORE-9503']);
  assert.ok(!state('CORE-9504').meta.merged);
});

test('a run that merged while nothing watched, and has not started resolve, is reported once', () => {
  mkRun('CORE-9505', 505);
  const s = path.join(HOME, 'runs', 'CORE-9505', 'state.json'); const j = JSON.parse(fs.readFileSync(s, 'utf8')); j.meta.merged = true; j.meta.prs.demo.state = 'merged'; fs.writeFileSync(s, JSON.stringify(j));
  const r = ergon(['watch', '--timeout', '3', '--interval', '1'], { FAKE_STATE: 'OPEN' });
  ok(r); assert.ok(JSON.parse(r.stdout.split('\n').filter((l) => l.startsWith('{')).pop()).events.some((e) => e.key === 'CORE-9505' && e.reason === 'merged'));
  ok(ergon(['start', 'CORE-9505', 'resolve']));
  const again = ergon(['watch', '--timeout', '2', '--interval', '1'], { FAKE_STATE: 'OPEN' });
  assert.ok(!/CORE-9505/.test(again.stdout)); // resolve has started: not reported again
});

test('notify sends a toast that links to the run', () => {
  const r = ergon(['notify', 'CORE-9501', 'Root', 'Cause', 'needed']); ok(r);
  assert.match(r.stdout, /NOTIFY \| Ergon: CORE-9501 \| Root Cause needed \| http:\/\/localhost:3040\/#\/runs\/CORE-9501/);
});

const lastJson = (r) => JSON.parse(r.stdout.split('\n').filter((l) => l.startsWith('{')).pop());
const addFollowup = (key, num) => ok(ergon(['pr', key, 'demo', `https://github.com/o/r/pull/${num}`, String(num), '--followup', '--note', 'x']));
const patchRun = (key, f) => { const p = path.join(HOME, 'runs', key, 'state.json'), j = JSON.parse(fs.readFileSync(p, 'utf8')); f(j); fs.writeFileSync(p, JSON.stringify(j)); };
// follow-ups are recorded from the dashboard-less CLI without a worktree, so give them the github host the way mkRun does
const gh = (key) => patchRun(key, (j) => (j.meta.followups || []).forEach((f) => { f.host = 'github'; f.slug = 'o/r'; }));

test('a merged run that gets a new PR is watched again and not reported as merged', () => {
  mkRun('CORE-9510', 510);
  patchRun('CORE-9510', (j) => { j.meta.merged = true; j.meta.prs.demo.state = 'merged'; });
  ok(ergon(['pr', 'CORE-9510', 'demo', 'https://github.com/o/r/pull/511', '511']));
  patchRun('CORE-9510', (j) => { Object.assign(j.meta.prs.demo, { host: 'github', slug: 'o/r' }); });
  const s = state('CORE-9510'); assert.strictEqual(s.meta.merged, false); assert.strictEqual(s.meta.prs.demo.state, 'open');
  const r = ergon(['watch', '--timeout', '3', '--interval', '1'], { FAKE_STATE: 'OPEN', FAKE_IC_511: '1' });
  ok(r); const ev = lastJson(r).events.find((e) => e.key === 'CORE-9510');
  assert.strictEqual(ev.reason, 'new_feedback');   // watched as an open run, not reported as merged
  assert.strictEqual(state('CORE-9510').meta.merged, false);
});

test('a follow-up PR with new review feedback is reported, with its number, and ack covers it', () => {
  mkRun('CORE-9511', 520); addFollowup('CORE-9511', 521); gh('CORE-9511');
  const r = ergon(['watch-pr', 'CORE-9511', '--timeout', '3', '--interval', '1'], { FAKE_STATE: 'OPEN', FAKE_IC_521: '1' });
  ok(r); const o = lastJson(r);
  assert.strictEqual(o.reason, 'new_feedback');
  assert.deepStrictEqual(o.new_feedback.map((x) => [x.repo, x.pr, x.followup, x.ids]), [['demo', 521, true, ['ic:9521@t']]]);
  ok(ergon(['watch-pr', 'CORE-9511', '--ack'], { FAKE_STATE: 'OPEN', FAKE_IC_521: '1' }));
  assert.deepStrictEqual(state('CORE-9511').meta.followups[0].seen, ['ic:9521@t']);
  const again = ergon(['watch-pr', 'CORE-9511', '--timeout', '2', '--interval', '1'], { FAKE_STATE: 'OPEN', FAKE_IC_521: '1' });
  assert.strictEqual(lastJson(again).reason, 'timeout');
});

test('a follow-up PR with a failing check is reported', () => {
  mkRun('CORE-9512', 530); addFollowup('CORE-9512', 531); gh('CORE-9512');
  const o = lastJson(ergon(['watch-pr', 'CORE-9512', '--timeout', '3', '--interval', '1'], { FAKE_STATE: 'OPEN', FAKE_CHECK_531: 'FAILURE' }));
  assert.strictEqual(o.reason, 'checks_failed');
  assert.deepStrictEqual(o.failed_checks.map((x) => [x.repo, x.pr, x.followup, x.checks]), [['demo', 531, true, ['build']]]);
});

test('merged main PRs with an open follow-up are not "merged"; all merged is, and meta.merged is set', () => {
  mkRun('CORE-9513', 540); addFollowup('CORE-9513', 541); gh('CORE-9513');
  const r = ergon(['watch-pr', 'CORE-9513', '--timeout', '2', '--interval', '1'], { FAKE_STATE: 'OPEN', FAKE_STATE_540: 'MERGED' });
  assert.strictEqual(lastJson(r).reason, 'timeout'); assert.ok(!state('CORE-9513').meta.merged);
  const all = ergon(['watch-pr', 'CORE-9513', '--timeout', '3', '--interval', '1'], { FAKE_STATE: 'MERGED' });
  assert.strictEqual(lastJson(all).reason, 'merged');
  const s = state('CORE-9513'); assert.strictEqual(s.meta.merged, true); assert.strictEqual(s.meta.followups[0].state, 'merged');
});

test('a closed follow-up is reported once and then no longer polled', () => {
  mkRun('CORE-9514', 550); addFollowup('CORE-9514', 551); gh('CORE-9514');
  assert.strictEqual(lastJson(ergon(['watch-pr', 'CORE-9514', '--timeout', '3', '--interval', '1'], { FAKE_STATE: 'OPEN', FAKE_STATE_551: 'CLOSED' })).reason, 'closed_unmerged');
  assert.strictEqual(state('CORE-9514').meta.followups[0].state, 'closed');
});
