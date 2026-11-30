import assert from 'node:assert/strict';
import * as ledger from '../../src/hooks/actions.js';
import type {
  ActionTask,
  ActionFragment,
  ActionEvent,
  ActionCoverage,
  ClauseEvidence,
  ActionResult,
} from '../../src/hooks/actions.js';

export function actionDispatch(result: ActionResult) {
  assert.ok(result.dispatch);
  assert.notEqual(result.dispatch.phase, 'collect');
  if (result.dispatch.phase === 'collect') throw new Error('Expected an action dispatch');
  return result.dispatch;
}
export function required<T>(value: T | undefined): T {
  assert.ok(value !== undefined);
  return value;
}

export const task = (mode = 'edit'): ActionTask => ({ id: 'task', mode, actor: 'main' });
export const fragment = (id: string, extra: Partial<ActionFragment> = {}): ActionFragment => ({
  id,
  path: `${id}.ts`,
  version: 'v1',
  contract: 'c1',
  comparison: 'base',
  clauses: ['correctness', 'checks'],
  ...extra,
});
export const A = fragment('A');
export const B = fragment('B');
export const act = (
  state: ActionTask,
  event: Omit<ActionEvent, 'actor'> & { actor?: string },
  fragments: ActionFragment[] = [A, B],
) => ledger.handleAction(state, { actor: 'main', ...event }, fragments);
export const claim = (state: ActionTask, ids = ['A'], extra: Partial<ActionEvent> = {}) =>
  act(state, { type: 'claim', phase: 'review', fragmentIds: ids, ...extra });

export const coverage = (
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
export const report = (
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
export const summary = (state: ActionTask, fragments: ActionFragment[] = [A, B]) =>
  required(act(state, { type: 'summary' }, fragments).summary);

export const stop = (
  state: ActionTask,
  extra: Partial<ActionEvent> = {},
  fragments: ActionFragment[] = [A, B],
) => act(state, { type: 'stop', ...extra }, fragments);

export function findingsTask() {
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
