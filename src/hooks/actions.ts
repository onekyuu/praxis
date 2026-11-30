import { randomUUID } from 'node:crypto';
import type {
  Action,
  ActionEvent,
  ActionFragment,
  ActionResult,
  ActionTask,
  InitializedTask,
} from './action-types.js';
import { key, reply, usable } from './action-evidence.js';
import { concerns, disposition, summarize } from './action-findings.js';
import { receiveReport } from './action-reports.js';

export type {
  FragmentIdentity,
  ActionFragment,
  ClauseEvidence,
  ActionCoverage,
  ReportFinding,
  Finding,
  DispositionResult,
  ActionReport,
  ReportEvent,
  ActionPhase,
  Action,
  ActionTask,
  ActionEvent,
  ActionDispatch,
  CollectDispatch,
  FragmentSummary,
  ActionSummary,
  ActionResult,
} from './action-types.js';

function initialize(task: ActionTask): asserts task is InitializedTask {
  task.actions ??= [];
  task.findings ??= [];
}

function claim(
  task: InitializedTask,
  event: ActionEvent,
  fragments: ActionFragment[],
): ActionResult {
  const phase = event.phase;
  if (
    event.expiresAt !== undefined &&
    (!Number.isFinite(event.expiresAt) || (event.now ?? NaN) >= event.expiresAt)
  )
    return reply('expired');
  if (task.mode === 'question' || (phase !== 'review' && phase !== 'fix' && phase !== 'recheck'))
    return reply('unavailable');
  if (phase !== 'review' && (task.mode !== 'edit' || task.allowFix === false))
    return reply('unavailable');
  const previous = task.actions.filter((action) => action.phase === phase);
  if ((task.kind ?? task.mode) === 'review' && previous.length)
    return { status: 'duplicate', actionId: previous[0].id };
  let findingIds: string[] = [];
  let candidates = fragments.filter(
    (fragment) =>
      usable(fragment) &&
      ((task.kind ?? task.mode) === 'review' ||
        !event.fragmentIds ||
        event.fragmentIds.includes(fragment.id)),
  );
  if (phase === 'review') candidates = candidates.filter((fragment) => !fragment.fixActionId);
  if (phase === 'fix') {
    const eligible = task.findings.filter(
      (finding) =>
        finding.automatic &&
        !task.actions
          .find((action) => action.id === finding.actionId)
          ?.conflicts?.includes(key(finding.fragment)) &&
        !finding.fixActionId &&
        finding.status === 'unresolved' &&
        (!event.findingIds || event.findingIds.includes(finding.id)) &&
        candidates.some((fragment) => key(fragment) === key(finding.fragment)),
    );
    findingIds = eligible.map((finding) => finding.id);
    candidates = candidates.filter((fragment) =>
      eligible.some((finding) => finding.fragmentId === fragment.id),
    );
  }
  if (phase === 'recheck') {
    candidates = candidates.filter((fragment) => {
      const fix = task.actions.find(
        (action) => action.id === fragment.fixActionId && action.phase === 'fix',
      );
      return fix && !previous.some((action) => action.fixActionIds?.includes(fix.id));
    });
    findingIds = task.findings
      .filter((finding) =>
        candidates.some(
          (fragment) =>
            fragment.fixActionId === finding.fixActionId &&
            (fragment.findingIds ?? [finding.id]).includes(finding.id),
        ),
      )
      .map((finding) => finding.id);
  }
  const owned = new Map(
    previous.flatMap((action) => action.fragments.map((f) => [key(f), action.id])),
  );
  const reusedActionIds = [
    ...new Set(candidates.map((f) => owned.get(key(f))).filter((id) => id !== undefined)),
  ];
  const fresh = candidates.filter((f) => !owned.has(key(f)));
  if (!fresh.length) {
    if (!reusedActionIds.length) return reply('unavailable');
    return { status: 'duplicate', actionId: reusedActionIds[0], reusedActionIds };
  }
  const action: Action = {
    id: randomUUID(),
    phase,
    executor: event.executor ?? event.actor,
    fragments: structuredClone(fresh),
    findingIds,
    status: 'pending',
    ...(phase === 'recheck'
      ? { fixActionIds: [...new Set(fresh.map((fragment) => fragment.fixActionId!))] }
      : {}),
    ...(event.expiresAt !== undefined ? { expiresAt: event.expiresAt } : {}),
  };
  task.actions.push(action);
  if (phase === 'fix')
    for (const finding of task.findings)
      if (findingIds.includes(finding.id)) finding.fixActionId = action.id;
  return {
    status: 'registered',
    ...(reusedActionIds.length && { reusedActionIds }),
    dispatch: {
      actionId: action.id,
      phase,
      executor: action.executor,
      fragments: structuredClone(fresh),
      findingIds,
    },
  };
}

function stop(
  task: InitializedTask,
  event: ActionEvent,
  fragments: ActionFragment[],
): ActionResult {
  for (const finding of task.findings.filter(
    (item) => item.fixActionId && item.status !== 'resolved' && item.status !== 'exception',
  )) {
    const correction = fragments.find(
      (fragment) => fragment.fixActionId === finding.fixActionId && concerns(finding, fragment),
    );
    if (correction) {
      finding.correctedFragmentId = correction.id;
      finding.reason ??= 'Correction observed; local recheck required';
    } else {
      finding.reason ??= 'Correction unverified; disposition callback missing';
    }
  }
  const visible = structuredClone({ actions: task.actions, findings: task.findings });
  for (const report of event.visibleReports ?? []) {
    const action = visible.actions.find((item) => item.id === report.actionId);
    if (
      action &&
      action.executor === report.actor &&
      action.status !== 'closed' &&
      !(action.expiresAt !== undefined && (event.now ?? NaN) >= action.expiresAt)
    ) {
      receiveReport(visible, action, report);
      for (const record of action.reports ?? []) record.persisted = false;
    }
  }
  const collect: string[] = [];
  for (const action of task.actions.filter((item) => item.status === 'pending')) {
    const hasVisible =
      visible.actions.find((item) => item.id === action.id)?.status === 'completed';
    const live = action.executor !== event.actor && event.runningActors?.includes(action.executor);
    const expired = action.expiresAt !== undefined && (event.now ?? NaN) >= action.expiresAt;
    if (!hasVisible && live && event.canCollect && !expired && !action.collected) {
      action.collected = true;
      collect.push(action.id);
    } else {
      action.status = 'closed';
      action.closeReason = hasVisible ? 'visible-report-only' : expired ? 'expired' : 'incomplete';
    }
  }
  if (collect.length)
    return {
      status: 'registered',
      done: false,
      dispatch: { phase: 'collect', actionIds: collect },
    };
  for (const phase of ['review', 'fix', 'recheck']) {
    const next = claim(task, { ...event, phase }, fragments);
    if (next.dispatch) return { ...next, done: false };
  }
  return { status: 'registered', done: true, summary: summarize(visible, fragments) };
}

export function handleAction(
  task: ActionTask | null | undefined,
  event: ActionEvent,
  fragments: ActionFragment[] = [],
): ActionResult {
  if (!task || task.closed || task.status === 'closed' || task.status === 'interrupted')
    return reply('expired');
  initialize(task);
  if (event.type === 'close-actions') {
    for (const action of task.actions)
      if (action.status === 'pending' && !event.keep?.includes(action.id)) {
        action.status = 'closed';
        action.closeReason = event.reason ?? 'closed';
      }
    return reply('registered');
  }
  if (event.type === 'stop') return stop(task, event, fragments);
  if (event.type === 'summary')
    return { status: 'registered', summary: summarize(task, fragments) };
  if (event.type === 'claim') return claim(task, event, fragments);
  const action = task.actions.find((candidate) => candidate.id === event.actionId);
  if (!action) return reply('expired');
  if (action.executor !== event.actor) return reply('conflict');
  if (action.phase === 'fix' && (task.mode !== 'edit' || task.allowFix === false))
    return reply('expired');
  if (
    action.status === 'closed' ||
    (action.expiresAt !== undefined && (event.now ?? NaN) >= action.expiresAt)
  )
    return reply('expired');
  if (event.type === 'check-action') {
    if (action.status !== 'pending') return reply('expired');
    const current = action.fragments.every((old) =>
      fragments.some(
        (fragment) =>
          usable(fragment) &&
          (key(fragment) === key(old) ||
            (action.phase === 'fix' &&
              fragment.fixActionId === action.id &&
              fragment.path === old.path)),
      ),
    );
    return reply(current ? 'registered' : 'expired');
  }
  if (event.type === 'report') return receiveReport(task, action, event);
  if (event.type === 'disposition') return disposition(task, action, event);
  return reply('unavailable');
}
