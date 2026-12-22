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
  echo "{\\"state\\":\\"$st\\",\\"reviewDecision\\":\\"APPROVED\\",\\"statusCheckRollup\\":[]}"
else
  echo "[]"
fi
`, { mode: 0o755 });
const env = (extra = {}) => ({ ...process.env, PATH: `${BINDIR}:${process.env.PATH}`, ERGON_HOME: HOME, ERGON_SSH_SETUP: 'true', ERGON_NOTIFY: 'log', ...extra });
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
  const s = path.join(HOME, 'runs', 'CORE-9505', 'state.json'); const j = JSON.parse(fs.readFileSync(s, 'utf8')); j.meta.merged = true; fs.writeFileSync(s, JSON.stringify(j));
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
