import { randomUUID } from 'node:crypto';
import { validPath, within } from './paths.js';

import type { Task } from './task-types.js';
import type { ClosedTask, Session } from './store.js';

export interface RequestEvent {
  allowFix?: boolean;
  root: string;
  mode?: string;
  scope?: unknown;
  turn: string;
  actor: string;
  relation?: string;
}

export interface ContinuationEvent {
  actor: string;
  token?: string;
  turn: string;
  now?: number;
}

interface ContinuationDispatch {
  actionId?: string;
  actionIds?: string[];
}

export const expired = () => ({ status: 'expired' as const });
export const registered = () => ({ status: 'registered' as const });
export const duplicate = () => ({ status: 'duplicate' as const });

export function validId(id: unknown): id is string {
  return typeof id === 'string' && id.length > 0 && id.length <= 1024 && !(id in Object.prototype);
}

export async function submitRequest<B>(
  session: Session<Task<B> | ClosedTask>,
  event: RequestEvent,
  now: number,
  capture: (task: Task<B>) => B | Promise<B>,
  close: (session: Session<Task<B> | ClosedTask>, rootId: string, now: number) => void,
) {
  const { root, mode, scope = ['.'], turn, actor, relation } = event;
  const previous = session.tasks[root];
  if (
    previous?.closed ||
    Object.values(session.tasks).some((task) => task.closed && task.turns?.includes(turn))
  )
    return expired();
  if (previous && previous.actor !== actor) return expired();
  if (previous?.turns.includes(turn)) return duplicate();
  if (relation === 'unknown' && previous && session.active === root) {
    previous.suspended = true;
    return { status: 'unavailable' as const, gaps: ['无法确认请求关联，已暂停自动派发'] };
  }
  if (relation === 'supplement' && previous && session.active === root) {
    if (event.allowFix === false) previous.allowFix = false;
    if (event.scope !== undefined) {
      if (!Array.isArray(scope) || !scope.every(validPath)) {
        previous.suspended = true;
        return { status: 'unavailable' as const, gaps: ['无法解析新的授权范围'] };
      }
      previous.scope = [
        ...new Set([
          ...scope.filter((p) => within(p, previous.scope)),
          ...previous.scope.filter((p) => within(p, scope)),
        ]),
      ];
    }
    if (mode === 'question' || (mode === 'review' && previous.mode === 'edit'))
      previous.mode = mode;
    previous.turns.push(turn);
    previous.turn = turn;
    return registered();
  }
  if (
    previous ||
    relation !== 'new' ||
    (mode !== 'edit' && mode !== 'review' && mode !== 'question') ||
    !Array.isArray(scope) ||
    !scope.every(validPath)
  )
    return expired();
  if (session.active) close(session, session.active, now);
  const task: Task<B> = {
    root,
    actor,
    kind: mode,
    allowFix: event.allowFix,
    mode,
    scope,
    turn,
    turns: [turn],
    workers: [],
    writes: [],
    pendingWrites: [],
    gaps: [],
    tokens: [],
    stops: [],
    worktrees: [],
    createdAt: now,
  };
  if (mode !== 'question') task.baseline = await capture(task);
  session.tasks[root] = task;
  session.active = root;
  return registered();
}

export function attachContinuation<T extends { dispatch: ContinuationDispatch }>(
  task: Pick<Task<unknown>, 'tokens' | 'turn'>,
  result: T,
): T & { token: string };
export function attachContinuation<T extends { dispatch?: ContinuationDispatch }>(
  task: Pick<Task<unknown>, 'tokens' | 'turn'>,
  result: T,
): T & { token?: string };
export function attachContinuation<T extends { dispatch?: ContinuationDispatch }>(
  task: Pick<Task<unknown>, 'tokens' | 'turn'>,
  result: T,
): T & { token?: string } {
  if (!result.dispatch) return result;
  const token = randomUUID();
  task.tokens.push({
    token,
    issued: task.turn,
    actionId: result.dispatch.actionId,
    actionIds:
      result.dispatch.actionIds ?? (result.dispatch.actionId ? [result.dispatch.actionId] : []),
  });
  return { ...result, token };
}

export function continueTask(
  task: Pick<Task<unknown>, 'tokens' | 'turn' | 'turns' | 'actor' | 'suspended' | 'actions'>,
  event: ContinuationEvent,
) {
  const item = task.tokens.find((entry) => entry.token === event.token);
  if (task.actor !== event.actor || !item || task.suspended) return expired();
  if (item.turn === event.turn && task.turn === event.turn)
    return { ...duplicate(), actionId: item.actionId };
  if (item.turn || item.issued !== task.turn || task.turns.includes(event.turn)) return expired();
  if (
    !item.actionIds.some((id) =>
      task.actions?.some(
        (a) =>
          a.id === id &&
          a.status === 'pending' &&
          (a.expiresAt == null || (event.now ?? NaN) < a.expiresAt),
      ),
    )
  )
    return expired();
  item.turn = event.turn;
  task.turn = event.turn;
  task.turns.push(event.turn);
  return { ...registered(), actionId: item.actionId };
}
