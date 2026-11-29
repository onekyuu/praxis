import assert from 'node:assert/strict';
import test from 'node:test';
import {
  A,
  B,
  act,
  actionDispatch,
  claim,
  coverage,
  findingsTask,
  fragment,
  report,
  required,
  stop,
  summary,
  task,
} from './actions-fixture.js';

test('partial fix with lost callback reconciles A, rechecks once and never fixes recheck findings', () => {
  const state = findingsTask();
  const fix = stop(state);
  assert.equal(fix.dispatch?.phase, 'fix');
  assert.deepEqual(fix.dispatch.findingIds, ['fa', 'fb']);
  const corrected = {
    ...A,
    version: 'v2',
    fixActionId: fix.dispatch.actionId,
    findingIds: ['fa'],
    line: 900,
  };
  const recheck = stop(state, {}, [corrected, B]);
  assert.equal(actionDispatch(recheck).phase, 'recheck');
  assert.deepEqual(
    actionDispatch(recheck).fragments.map((f) => f.id),
    ['A'],
  );
  const recheckId = actionDispatch(recheck).actionId;
  act(
    state,
    {
      type: 'report',
      actionId: recheckId,
      coverage: [coverage(corrected)],
      findings: [{ id: 'still-bad', fragmentId: 'A', message: 'Still wrong' }],
    },
    [corrected, B],
  );
  const final = stop(state, {}, [corrected, B]);
  assert.equal(final.done, true);
  assert.equal(final.dispatch, undefined);
  assert.deepEqual(
    required(final.summary)
      .unresolved.map((f) => f.id)
      .sort(),
    ['fa', 'fb', 'still-bad'],
  );
  assert.equal(required(state.actions).filter((a) => a.phase === 'fix').length, 1);
  assert.equal(required(state.actions).filter((a) => a.phase === 'recheck').length, 1);
  assert.equal(
    act(state, { type: 'claim', phase: 'fix', executor: 'new', findingIds: ['fa'] }, [corrected, B])
      .dispatch,
    undefined,
  );
});

test('disposition registers reasons but only real corrected version and passing recheck resolve finding', () => {
  const state = findingsTask();
  const fix = actionDispatch(stop(state));
  const results = [
    { findingId: 'fa', status: 'fixed', fragmentIds: ['A'], reason: 'Corrected' },
    { findingId: 'fb', status: 'unresolved', reason: 'Write failed' },
  ];
  assert.equal(
    act(state, { type: 'disposition', actionId: fix.actionId, results }).status,
    'registered',
  );
  assert.equal(
    act(state, { type: 'disposition', actionId: fix.actionId, results }).status,
    'duplicate',
  );
  assert.deepEqual(summary(state).passed, []);
  const corrected = { ...A, version: 'v2', fixActionId: fix.actionId, findingIds: ['fa'] };
  const recheck = actionDispatch(stop(state, {}, [corrected, B]));
  assert.equal(recheck.phase, 'recheck');
  act(
    state,
    { type: 'report', actionId: recheck.actionId, coverage: [coverage(corrected)], findings: [] },
    [corrected, B],
  );
  const final = stop(state, {}, [corrected, B]);
  assert.equal(final.done, true);
  assert.deepEqual(required(final.summary).passed, ['A']);
  assert.deepEqual(
    required(final.summary).unresolved.map((f) => [f.id, f.reason]),
    [['fb', 'Write failed']],
  );
});

test('authorization narrowing blocks pending fix before writing, and reverted findings close', () => {
  const state = findingsTask();
  const fix = actionDispatch(stop(state));
  state.mode = 'review';
  assert.equal(act(state, { type: 'check-action', actionId: fix.actionId }).status, 'expired');
  assert.equal(stop(state).dispatch, undefined);
  const reverted = findingsTask();
  const final = stop(reverted, {}, []);
  assert.equal(final.done, true);
  assert.deepEqual(required(final.summary).unresolved, []);
  assert.deepEqual(required(final.summary).withdrawn, ['A', 'B']);
});

test('changed fragment IDs retain original correction budget and findings through recheck', () => {
  const state = findingsTask();
  const fix = actionDispatch(stop(state));
  const corrected = fragment('A-new', {
    path: 'A.ts',
    version: 'v2',
    fixActionId: fix.actionId,
    findingIds: ['fa'],
  });
  const recheck = actionDispatch(stop(state, {}, [corrected, B]));
  assert.equal(recheck.phase, 'recheck');
  const before = summary(state, [corrected, B]);
  assert.deepEqual(before.withdrawn, []);
  assert.deepEqual(
    before.unresolved.map((f) => f.id),
    ['fa', 'fb'],
  );
  assert.match(
    required(before.unresolved.find((f) => f.id === 'fb')?.reason),
    /missing|unverified/i,
  );
  act(
    state,
    { type: 'report', actionId: recheck.actionId, coverage: [coverage(corrected)], findings: [] },
    [corrected, B],
  );
  const final = stop(state, {}, [corrected, B]);
  assert.deepEqual(required(final.summary).passed, ['A-new']);
  assert.deepEqual(
    required(final.summary).unresolved.map((f) => f.id),
    ['fb'],
  );
});

test('unverified or contradictory review evidence cannot authorize automatic correction', () => {
  const state = task();
  const actionId = actionDispatch(claim(state)).actionId;
  report(state, actionId, [coverage({ ...A, version: 'other' })], {
    findings: [{ id: 'f', fragmentId: 'A', message: 'Bug' }],
  });
  const final = stop(state, {}, [A]);
  assert.equal(final.dispatch, undefined);
  assert.equal(final.done, true);
  assert.deepEqual(required(final.summary).unknown, ['A']);
});
