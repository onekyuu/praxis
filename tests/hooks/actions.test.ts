import assert from 'node:assert/strict';
import test from 'node:test';
import * as ledger from '../../src/hooks/actions.js';
import type {
  ActionTask,
  ActionFragment,
  ActionEvent,
  ActionCoverage,
  ClauseEvidence,
  ActionResult,
} from '../../src/hooks/actions.js';

function actionDispatch(result: ActionResult) {
  assert.ok(result.dispatch);
  assert.notEqual(result.dispatch.phase, 'collect');
  if (result.dispatch.phase === 'collect') throw new Error('Expected an action dispatch');
  return result.dispatch;
}
function required<T>(value: T | undefined): T {
  assert.ok(value !== undefined);
  return value;
}

const task = (mode = 'edit'): ActionTask => ({ id: 'task', mode, actor: 'main' });
const fragment = (id: string, extra: Partial<ActionFragment> = {}): ActionFragment => ({
  id,
  path: `${id}.ts`,
  version: 'v1',
  contract: 'c1',
  comparison: 'base',
  clauses: ['correctness', 'checks'],
  ...extra,
});
const A = fragment('A');
const B = fragment('B');
const act = (
  state: ActionTask,
  event: Omit<ActionEvent, 'actor'> & { actor?: string },
  fragments: ActionFragment[] = [A, B],
) => ledger.handleAction(state, { actor: 'main', ...event }, fragments);
const claim = (state: ActionTask, ids = ['A'], extra: Partial<ActionEvent> = {}) =>
  act(state, { type: 'claim', phase: 'review', fragmentIds: ids, ...extra });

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

const coverage = (
  f: ActionFragment,
  clauses = f.clauses ?? [],
): Omit<ActionCoverage, 'clauses'> & { clauses: ClauseEvidence[] } => ({
  id: f.id,
  version: f.version,
  contract: f.contract,
  comparison: f.comparison,
  read: true,
  clauses: clauses.map((id) => ({ id, status: 'verified', evidence: `${id} inspected` })),
});
const report = (
  state: ActionTask,
  actionId: string,
  items: ActionCoverage[],
  extra: Partial<ActionEvent> = {},
) =>
  act(state, {
    type: 'report',
    actionId,
    coverage: items,
    findings: [],
    conclusion: 'Checked source',
    ...extra,
  });
const summary = (state: ActionTask, fragments: ActionFragment[] = [A, B]) =>
  required(act(state, { type: 'summary' }, fragments).summary);

test('partial read-only report reviews A and leaves B unreviewed with clause gaps visible', () => {
  const state = task('review');
  const actionId = actionDispatch(claim(state)).actionId;
  assert.equal(report(state, actionId, [coverage(A, ['correctness'])]).status, 'registered');
  const result = summary(state);
  assert.deepEqual(result.reviewed, ['A']);
  assert.deepEqual(result.unreviewed, ['B']);
  assert.deepEqual(result.passed, []);
  assert.deepEqual(result.fragments[0].missingClauses, ['checks']);
  assert.deepEqual(result.fragments[0].verifiedClauses, ['correctness']);
  assert.equal(result.reports[0].conclusion, 'Checked source');
});

test('working-tree diagnostics and changed contracts cannot pass staged/current versions', () => {
  const state = task();
  const first = actionDispatch(claim(state)).actionId;
  assert.equal(
    report(state, first, [coverage({ ...A, version: 'working-tree' })]).status,
    'registered',
  );
  assert.deepEqual(summary(state).unknown, ['A']);
  const current = { ...A, contract: 'c2', line: 100 };
  const second = actionDispatch(
    act(state, { type: 'claim', phase: 'review', fragmentIds: ['A'] }, [current]),
  ).actionId;
  assert.equal(report(state, second, [coverage(current)]).status, 'registered');
  assert.equal(report(state, first, [coverage(A)], { reportId: 'late' }).status, 'conflict');
  assert.deepEqual(summary(state, [current]).passed, ['A']);
  assert.equal(
    act(state, { type: 'claim', phase: 'review' }, [{ ...current, line: 200, layer: 'commit' }])
      .status,
    'duplicate',
  );
});

test('idempotent reports do not duplicate findings and conflicts only invalidate conflicting fragments', () => {
  const state = task();
  const actionId = actionDispatch(claim(state, ['A', 'B'])).actionId;
  const findings = [{ id: 'f1', fragmentId: 'A', message: 'Bug' }];
  assert.equal(
    report(state, actionId, [coverage(A), coverage(B)], { findings }).status,
    'registered',
  );
  assert.equal(
    report(state, actionId, [coverage(A), coverage(B)], { findings }).status,
    'duplicate',
  );
  assert.equal(summary(state).unresolved.length, 1);
  assert.equal(
    report(state, actionId, [coverage(A, ['correctness']), coverage(B)], { findings }).status,
    'conflict',
  );
  assert.deepEqual(summary(state).unknown, ['A']);
  assert.deepEqual(summary(state).passed, ['B']);
});

const stop = (
  state: ActionTask,
  extra: Partial<ActionEvent> = {},
  fragments: ActionFragment[] = [A, B],
) => act(state, { type: 'stop', ...extra }, fragments);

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

function findingsTask() {
  const state = task();
  const actionId = actionDispatch(claim(state, ['A', 'B'])).actionId;
  report(state, actionId, [coverage(A), coverage(B)], {
    findings: [
      { id: 'fa', fragmentId: 'A', message: 'A bug' },
      { id: 'fb', fragmentId: 'B', message: 'B bug' },
    ],
  });
  return state;
}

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

test('normalized fragment identity survives line movement while mechanical checks remain version bound', () => {
  const state = task();
  const original = fragment('A', { coverageVersion: 'body', diagnosticClauses: ['checks'] });
  const actionId = actionDispatch(
    act(state, { type: 'claim', phase: 'review' }, [original]),
  ).actionId;
  const checked = coverage(original);
  required(checked.clauses.find((c) => c.id === 'checks')).version = 'v1';
  act(state, { type: 'report', actionId, coverage: [checked], findings: [] }, [original]);
  assert.deepEqual(summary(state, [original]).passed, ['A']);
  const relocated = { ...original, version: 'v2', line: 200 };
  assert.equal(act(state, { type: 'claim', phase: 'review' }, [relocated]).status, 'duplicate');
  const current = summary(state, [relocated]);
  assert.deepEqual(current.reviewed, ['A']);
  assert.deepEqual(current.passed, []);
  assert.deepEqual(current.fragments[0].missingClauses, ['checks']);
});

test('same fragment ID in distinct staged and worktree versions requires distinct evidence', () => {
  const state = task('review');
  const staged = fragment('A', { version: 'index' });
  const working = fragment('A', { version: 'work' });
  const actionId = actionDispatch(
    act(state, { type: 'claim', phase: 'review' }, [staged, working]),
  ).actionId;
  act(state, { type: 'report', actionId, coverage: [coverage(staged)], findings: [] }, [
    staged,
    working,
  ]);
  let result = summary(state, [staged, working]);
  assert.equal(result.fragments[0].passed, true);
  assert.equal(result.fragments[1].passed, false);
  assert.equal(
    act(state, { type: 'report', actionId, coverage: [coverage(working)], findings: [] }, [
      staged,
      working,
    ]).status,
    'registered',
  );
  result = summary(state, [staged, working]);
  assert.equal(result.fragments[0].passed, true);
  assert.equal(result.fragments[1].passed, true);
});

test('unknown clause applicability and wrong-version diagnostic cannot silently pass', () => {
  for (const f of [fragment('A', { clauses: [] }), A]) {
    const state = task();
    const actionId = actionDispatch(act(state, { type: 'claim', phase: 'review' }, [f])).actionId;
    const checked = coverage(f);
    if (checked.clauses.length)
      Object.assign(checked.clauses[1], { kind: 'diagnostic', version: 'other' });
    act(state, { type: 'report', actionId, coverage: [checked], findings: [] }, [f]);
    assert.deepEqual(summary(state, [f]).passed, []);
  }
});

test('conflicting staged report does not invalidate separately checked worktree version', () => {
  const state = task('review');
  const staged = fragment('A', { version: 'index' });
  const working = fragment('A', { version: 'work' });
  const actionId = actionDispatch(
    act(state, { type: 'claim', phase: 'review' }, [staged, working]),
  ).actionId;
  act(
    state,
    { type: 'report', actionId, coverage: [coverage(staged), coverage(working)], findings: [] },
    [staged, working],
  );
  act(
    state,
    { type: 'report', actionId, coverage: [coverage(staged, ['correctness'])], findings: [] },
    [staged, working],
  );
  const result = summary(state, [staged, working]);
  assert.equal(result.fragments[0].status, 'unknown');
  assert.equal(result.fragments[1].passed, true);
});

test('contradictory zero-finding and negative reports preserve finding and make only affected coverage unknown', () => {
  const state = task();
  const actionId = actionDispatch(claim(state, ['A', 'B'])).actionId;
  report(state, actionId, [coverage(A), coverage(B)]);
  assert.equal(
    report(state, actionId, [coverage(A)], {
      findings: [{ id: 'late-negative', fragmentId: 'A', message: 'Bug' }],
    }).status,
    'conflict',
  );
  const result = summary(state);
  assert.deepEqual(result.unknown, ['A']);
  assert.deepEqual(result.passed, ['B']);
  assert.deepEqual(
    result.unresolved.map((f) => f.id),
    ['late-negative'],
  );
  assert.equal(stop(state).dispatch, undefined);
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
