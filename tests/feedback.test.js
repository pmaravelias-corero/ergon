// Run with: node --test tests/feedback.test.js
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { feedbackIds, isSeen } = require('../lib/feedback');

const bot = (id, body, updated_at) => ({ id, user: { login: 'claude[bot]' }, body, updated_at });

test('a review comment that is edited in place is new feedback again once it has finished', () => {
  const working = feedbackIds({ ic: [bot(1, 'Claude Code is working… I\'ll', 't1')] });
  assert.deepStrictEqual(working, []);                                  // a placeholder is not feedback yet, and is not marked seen
  const done = feedbackIds({ ic: [bot(1, '**Claude finished @x\'s task in 14s**', 't2')] });
  assert.deepStrictEqual(done, ['ic:1@t2']);
  assert.ok(!isSeen(done[0], []));
  const afterAck = ['ic:1@t2'];                                          // acknowledged, then the job edits it again
  assert.ok(isSeen('ic:1@t2', afterAck)); assert.ok(!isSeen('ic:1@t3', afterAck));
});

test('status-only bots do not count, a person does, and an old-format seen id still matches', () => {
  const ids = feedbackIds({ ic: [{ id: 2, user: { login: 'corero-gitops-flux[bot]' }, body: '| GitOps | Cancelled |', updated_at: 't' }, { id: 3, user: { login: 'someone' }, body: 'nit', updated_at: 't' }] });
  assert.deepStrictEqual(ids, ['ic:3@t']);
  assert.ok(isSeen('ic:3@t', ['ic:3']));
});

test('an approval with no text and a plain comment review are handled as before', () => {
  const ids = feedbackIds({ rvs: [{ id: 9, user: { login: 'a' }, state: 'APPROVED', body: '' }, { id: 10, user: { login: 'a' }, state: 'COMMENTED', body: '' }], rc: [{ id: 5, user: { login: 'a' }, updated_at: 'u' }] });
  assert.deepStrictEqual(ids, ['rv:9', 'rc:5@u']);
});
