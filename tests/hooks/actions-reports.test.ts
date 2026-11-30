import assert from 'node:assert/strict';
import test from 'node:test';
import {
  A,
  B,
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
