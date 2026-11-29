import assert from 'node:assert/strict';
import test from 'node:test';
import * as ledger from '../../src/hooks/actions.js';
import type { ActionTask } from '../../src/hooks/actions.js';
import {
  A,
  act,
  actionDispatch,
  claim,
  coverage,
  fragment,
  report,
  required,
  stop,
  summary,
  task,
} from './actions-fixture.js';

test('overlapping same-version claims dispatch each fragment once across executors', () => {
  const state = task();
  const first = claim(state, ['A'], { executor: 'one' });
  assert.equal(first.status, 'registered');
  const second = claim(state, ['A', 'B'], { executor: 'two' });
  assert.deepEqual(
    actionDispatch(second).fragments.map((f) => f.id),
    ['B'],
  );
  assert.equal(claim(state, ['A'], { executor: 'three' }).status, 'duplicate');
  assert.equal(claim(state, ['B']).dispatch, undefined);
  assert.equal(required(state.actions).length, 2);
});

test('read-only claims share one review and question mode dispatches nothing', () => {
  const state = task('review');
  assert.deepEqual(
    actionDispatch(claim(state)).fragments.map((f) => f.id),
    ['A', 'B'],
  );
  assert.equal(claim(state, ['B']).status, 'duplicate');
  assert.equal(act(state, { type: 'claim', phase: 'fix', findingIds: ['f'] }).dispatch, undefined);
  assert.equal(claim(task('question')).dispatch, undefined);
});

test('wrong executor, closed task and expired action cannot execute', () => {
  const state = task();
  const actionId = actionDispatch(claim(state, ['A'], { executor: 'one', expiresAt: 10 })).actionId;
  assert.equal(
    act(state, { type: 'check-action', actionId, actor: 'two', now: 1 }).status,
    'conflict',
  );
  assert.equal(
    act(state, { type: 'check-action', actionId, actor: 'one', now: 1 }).status,
    'registered',
  );
  assert.equal(
    act(state, { type: 'check-action', actionId, actor: 'one', now: 11 }).status,
    'expired',
  );
  state.closed = true;
  assert.equal(claim(state, ['B']).status, 'expired');
});

test('main actor never waits for itself and failed A does not prevent new independent B review', () => {
  const state = task();
  const first = act(state, { type: 'stop' }, [A]);
  assert.equal(first.done, false);
  assert.equal(actionDispatch(first).phase, 'review');
  const next = stop(state, { runningActors: ['main'], canCollect: true });
  assert.equal(actionDispatch(next).phase, 'review');
  assert.deepEqual(
    actionDispatch(next).fragments.map((f) => f.id),
    ['B'],
  );
  const final = stop(state);
  assert.equal(final.done, true);
  assert.deepEqual(required(final.summary).unreviewed, ['A', 'B']);
  assert.equal(stop(state).dispatch, undefined);
  assert.equal(required(state.actions).length, 2);
});

test('running delegate can be collected only once and a missing route never waits', () => {
  const state = task('review');
  const actionId = actionDispatch(claim(state, ['A'], { executor: 'worker' })).actionId;
  const collect = stop(state, { runningActors: ['worker'], canCollect: true });
  assert.ok(collect.dispatch);
  assert.equal(collect.dispatch.phase, 'collect');
  if (collect.dispatch.phase !== 'collect') throw new Error('Expected collection dispatch');
  assert.deepEqual(collect.dispatch.actionIds, [actionId]);
  const final = stop(state, { runningActors: ['worker'], canCollect: true });
  assert.equal(final.done, true);
  assert.equal(final.dispatch, undefined);
  assert.equal(report(state, actionId, [coverage(A)], { actor: 'worker' }).status, 'expired');
  const noRoute = task('review');
  claim(noRoute, ['A'], { executor: 'worker' });
  assert.equal(stop(noRoute, { runningActors: ['worker'], canCollect: false }).done, true);
});

test('read-only registration failure still delivers validated visible partial report without replay', () => {
  const state = task('review');
  const actionId = actionDispatch(claim(state)).actionId;
  const result = stop(state, {
    visibleReports: [
      {
        actionId,
        actor: 'main',
        coverage: [coverage(A)],
        findings: [],
        conclusion: 'A inspected; registration failed',
      },
    ],
  });
  assert.equal(result.done, true);
  assert.equal(result.dispatch, undefined);
  assert.deepEqual(required(result.summary).reviewed, ['A']);
  assert.deepEqual(required(result.summary).unreviewed, ['B']);
  assert.equal(required(result.summary).reports[0].persisted, false);
  assert.equal(required(state.actions)[0].reports, undefined);
  assert.equal(stop(state).dispatch, undefined);
});

test('closing pending actions prevents callbacks and unknown scope remains visible', () => {
  const state = task();
  const actionId = actionDispatch(claim(state)).actionId;
  assert.equal(act(state, { type: 'close-actions', reason: 'interrupted' }).status, 'registered');
  assert.equal(report(state, actionId, [coverage(A)]).status, 'expired');
  assert.deepEqual(summary(state, [fragment('unknown', { unknown: true })]).unknown, ['unknown']);
  assert.equal(stop(task('question')).done, true);
  assert.equal(required(stop(task('review'), {}, []).summary).fragments.length, 0);
});

test('check-action rejects stale source version and completed action execution', () => {
  const state = task();
  const actionId = actionDispatch(claim(state)).actionId;
  assert.equal(
    act(state, { type: 'check-action', actionId }, [{ ...A, version: 'changed' }]).status,
    'expired',
  );
  report(state, actionId, [coverage(A)]);
  assert.equal(act(state, { type: 'check-action', actionId }).status, 'expired');
});

test('already elapsed action deadline cannot consume a dispatch', () => {
  const task: ActionTask = { actor: 'main', mode: 'edit' };
  const result = ledger.handleAction(
    task,
    { type: 'claim', actor: 'main', phase: 'review', now: 101, expiresAt: 100 },
    [{ id: 'a', path: 'a.ts', version: 'v' }],
  );
  assert.equal(result.status, 'expired');
  assert.equal(result.dispatch, undefined);
  assert.equal(required(task.actions).length, 0);
});

test('交叠领取返回已有动作标识，仅为独立的新片段发出派发', () => {
  const state = task();
  const first = actionDispatch(claim(state, ['A']));
  const overlap = claim(state, ['A', 'B']);
  assert.deepEqual(overlap.reusedActionIds, [first.actionId]);
  assert.deepEqual(
    actionDispatch(overlap).fragments.map((f) => f.id),
    ['B'],
  );
  const repeat = claim(state, ['A']);
  assert.equal(repeat.status, 'duplicate');
  assert.equal(repeat.actionId, first.actionId);
  assert.equal(repeat.dispatch, undefined);
});
