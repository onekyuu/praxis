import { realpath } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { closeTask, transact, type ClosedTask, type Unavailable } from './store.js';
import { handleAction } from './actions.js';
import {
  beginWrite,
  endWrite,
  currentDelivery,
  requestBaseline,
  snapshotOptions,
} from './task-delivery.js';
import * as delivery from './delivery.js';
import {
  submitRequest,
  expired,
  registered,
  duplicate,
  continueTask,
  attachContinuation,
  validId,
} from './requests.js';
import { beforeEdit, guidanceGaps, registerGuidance } from './guidance.js';
import { validPath, within } from './paths.js';
import type { HookEvent, HookOptions, HookResult, Task, TaskSession } from './task-types.js';

type TimedEvent = HookEvent & { now: number };

function unavailable(reason: string): Unavailable {
  return { status: 'unavailable', gaps: [reason] };
}

async function delegateWorker(task: Task, event: TimedEvent, options: HookOptions) {
  if (!validId(event.worker) || !validId(event.delegationId) || event.worker === task.actor)
    return expired();
  const existing = task.workers.find((entry) => entry.actor === event.worker);
  const workspace = event.worktree ? await realpath(event.worktree) : event.workspace;
  if (existing)
    return existing.delegationId === event.delegationId && existing.workspace === workspace
      ? duplicate()
      : expired();
  if (
    workspace !== event.workspace &&
    !task.worktrees.some((entry) => entry.workspace === workspace)
  ) {
    task.worktrees.push({
      workspace,
      baseline: await delivery.captureBaseline(workspace, snapshotOptions(task, options)),
    });
  }
  task.workers.push({ actor: event.worker, delegationId: event.delegationId, workspace });
  return registered();
}

async function selectGuidance(task: Task, event: TimedEvent) {
  const module = event.module;
  if (!validPath(module) || !task.scope.some((s) => within(s, [module]) || within(module, [s])))
    return expired();
  if (!event.actionId) return registerGuidance(task, event, event.now);
  const action = task.actions?.find((a) => a.id === event.actionId);
  if (
    event.stage !== 'review' ||
    !action ||
    action.phase === 'fix' ||
    action.status !== 'pending' ||
    action.executor !== event.actor ||
    (action.expiresAt !== undefined && event.now >= action.expiresAt) ||
    !action.fragments.some((f) => within(f.path, [module]))
  )
    return expired();
  const verified = await currentDelivery(task, event.workspace);
  const checked = handleAction(task, { ...event, type: 'check-action' }, verified.fragments);
  if (checked.status !== 'registered') return { status: checked.status };
  const selected = registerGuidance(task, event, event.now);
  if (!['registered', 'duplicate'].includes(selected.status)) return selected;
  const current = await currentDelivery(task, event.workspace);
  for (const [index, old] of action.fragments.entries()) {
    const same = current.fragments.find(
      (f) =>
        f.id === old.id &&
        f.version === old.version &&
        f.coverageVersion === old.coverageVersion &&
        !f.unknown,
    );
    if (same && within(same.path, [module])) action.fragments[index] = same;
  }
  return { ...selected, fragments: action.fragments };
}

async function prepareEdit(task: Task, event: TimedEvent, workspace: string, options: HookOptions) {
  const targets = (event.targets ?? []).map((t) =>
    t && within(t.path, task.scope) && within(t.path, [t.module]) ? t : null,
  );
  if (event.actionId) {
    const action = task.actions?.find((a) => a.id === event.actionId && a.phase === 'fix');
    if (
      !action ||
      !targets.length ||
      targets.some(
        (t) =>
          !t ||
          !action.fragments.some(
            (f) => f.path === t.path || task.dependencies?.[f.path]?.includes(t.path),
          ),
      )
    )
      return expired();
    if (event.findingIds && !event.findingIds.every((id) => action.findingIds.includes(id)))
      return expired();
    const current = await currentDelivery(task, event.workspace);
    const check = handleAction(task, { ...event, type: 'check-action' }, current.fragments);
    if (check.status !== 'registered') return { status: check.status };
  }
  const result = beforeEdit(task, { ...event, targets });
  for (const gap of result.gaps) if (!task.gaps.includes(gap)) task.gaps.push(gap);
  if (!result.remind) {
    const conflict = await beginWrite(task, event, workspace, targets, options);
    if (conflict) return conflict;
  }
  return result;
}

async function processAction(
  session: TaskSession,
  task: Task,
  event: TimedEvent,
  main: boolean,
): Promise<HookResult> {
  if (
    event.executor &&
    event.executor !== task.actor &&
    !task.workers.some((w) => w.actor === event.executor)
  )
    return expired();
  if (!main && event.executor && event.executor !== event.actor) return expired();
  if (event.type === 'stop') {
    if (!validId(event.eventId) || task.stops.includes(event.eventId)) return duplicate();
    task.stops.push(event.eventId);
  }
  const current = await currentDelivery(task, event.workspace);
  const { summary, ...actionResult } = handleAction(
    task,
    task.suspended ? { ...event, type: 'summary' } : event,
    current.fragments,
  );
  const result: HookResult = actionResult;
  if (task.suspended && event.type === 'stop') result.done = true;
  if (summary)
    result.summary = {
      ...summary,
      guidanceGaps: guidanceGaps(task),
      gaps: task.gaps,
      unknownDelivery: current.unknown,
      reverted: current.reverted ?? [],
      withdrawn: current.reverted ?? [],
      drift:
        task.kind === 'review'
          ? {
              comparison: task.comparison,
              invalidated: current.invalidated ?? [],
              added: current.added ?? [],
            }
          : undefined,
    };
  if (event.type === 'stop' && result.done) closeTask(session, task.root, event.now);
  return event.type === 'stop' ? attachContinuation(task, result) : result;
}

// 宿主适配器负责确认根请求、当前轮次、执行者和用户授权，Skill 只提交动作数据。
export async function processEvent(
  input: HookEvent,
  options: HookOptions = {},
): Promise<HookResult> {
  let event: TimedEvent;
  if (
    !input ||
    ![input.session, input.root, input.turn, input.actor].every(validId) ||
    typeof input.workspace !== 'string' ||
    !isAbsolute(input.workspace)
  )
    return unavailable('缺少宿主请求关联');
  try {
    event = {
      ...input,
      workspace: await realpath(input.workspace),
      now: options.now ?? Date.now(),
    };
  } catch {
    return unavailable('无法定位工作区');
  }
  const committed = await transact<Task | ClosedTask, HookResult>(
    event,
    options,
    async (session) => {
      const task = session.tasks[event.root];
      if (event.type === 'request') {
        const before =
          task && !task.closed && JSON.stringify([task.mode, task.scope, task.allowFix]);
        const result = await submitRequest(
          session,
          event,
          event.now,
          (t) => requestBaseline(t, event, options),
          closeTask,
        );
        if (
          task &&
          !task.closed &&
          (task.suspended || before !== JSON.stringify([task.mode, task.scope, task.allowFix]))
        ) {
          const allowed = (task.actions ?? []).filter(
            (a) =>
              !task.suspended &&
              task.mode !== 'question' &&
              ((task.mode === 'edit' && task.allowFix !== false) || a.phase === 'review') &&
              a.fragments.every((f) => within(f.path, task.scope)),
          );
          handleAction(task, {
            actor: event.actor,
            type: 'close-actions',
            reason: 'authorization-changed',
            keep: allowed.map((a) => a.id),
          });
          task.tokens = [];
          for (const gap of 'gaps' in result ? result.gaps : [])
            if (!task.gaps.includes(gap)) task.gaps.push(gap);
        }
        return result;
      }
      if (!task || task.closed || session.active !== event.root) return expired();
      const main = task.actor === event.actor;
      const worker = task.workers.find((entry) => entry.actor === event.actor);
      if (!main && !worker) return expired();
      if (event.type === 'continue') return continueTask(task, event);
      if (task.turn !== event.turn) return expired();
      if (['interrupt', 'stop', 'delegate'].includes(event.type) && !main) return expired();
      if (event.type === 'delegate' && !task.suspended && task.mode !== 'question') {
        return delegateWorker(task, event, options);
      }
      if (event.type === 'interrupt' || (event.type === 'stop' && task.mode === 'question')) {
        closeTask(session, task.root, event.now);
        return { ...registered(), done: true };
      }
      if (task.suspended && !['stop', 'summary'].includes(event.type)) return expired();
      if (task.mode === 'question') return expired();
      const workspace = worker?.workspace ?? event.workspace;
      if (event.type === 'guidance') {
        return selectGuidance(task, event);
      }
      if (event.type === 'tool-started') {
        const token = task.pendingWrites.find(
          (w) => w.workspace === workspace && w.callId === event.callId && w.actor === event.actor,
        );
        if (!token) return expired();
        if (token.executionObserved) return duplicate();
        token.executionObserved = true;
        return registered();
      }
      if (event.type === 'post-edit') return endWrite(task, event, workspace);
      if (event.type === 'pre-edit' && task.mode === 'edit') {
        return prepareEdit(task, event, workspace, options);
      }
      if (
        ['claim', 'report', 'disposition', 'stop', 'check-action', 'summary'].includes(event.type)
      ) {
        return processAction(session, task, event, main);
      }
      return expired();
    },
  );
  if (committed.status === 'unavailable' && event.type === 'stop') {
    return { ...committed, done: true, visibleReports: event.visibleReports ?? [] };
  }
  return committed;
}
