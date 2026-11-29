import { createHash } from 'node:crypto';
import * as delivery from './delivery.js';
import { within, validPath } from './paths.js';
import { validId } from './requests.js';
import type {
  Task,
  HookEvent,
  HookOptions,
  HookResult,
  Target,
  ScopedFragment,
} from './task-types.js';
import type {
  SnapshotOptions,
  Snapshot,
  Comparison,
  WriteEdit,
  WriteToken,
  Fragment,
  UnknownFragment,
  Reconciliation,
  ComparisonReconciliation,
} from './delivery.js';

export interface CurrentDelivery {
  fragments: ScopedFragment[];
  unknown: UnknownFragment[];
  snapshot: Snapshot;
  reverted?: string[];
  invalidated?: string[];
  added?: Fragment[];
}

export function snapshotOptions(task: Pick<Task, 'scope'>, options: HookOptions): SnapshotOptions {
  const available = options.taskBytes ?? 2 * 1024 * 1024;
  return {
    ...options.snapshot,
    scope: task.scope,
    maxSnapshotBytes: options.snapshot?.maxSnapshotBytes ?? Math.floor(available / 8),
  };
}

export async function requestBaseline(
  task: Task,
  event: HookEvent,
  options: HookOptions,
): Promise<Snapshot | Comparison> {
  if (event.dependencies) task.dependencies = event.dependencies;
  const settings = { ...snapshotOptions(task, options), dependencies: task.dependencies };
  if (task.kind === 'review') {
    task.comparison = event.comparison ?? { target: 'worktree', currentDelivery: true };
    return delivery.captureComparison(event.workspace, {
      ...settings,
      ...task.comparison,
      dependencies: task.dependencies,
      scope: task.scope,
    });
  }
  return delivery.captureBaseline(event.workspace, settings);
}

export async function beginWrite(
  task: Task,
  event: HookEvent,
  workspace: string,
  targets: (Target | null)[],
  options: HookOptions,
): Promise<HookResult | undefined> {
  if (!validId(event.callId)) return;
  const paths = [...new Set(targets.filter((target) => target !== null).map((t) => t.path))];
  if (!paths.length) return;
  const existing = [...task.pendingWrites, ...task.writes].find(
    (w) => w.actor === event.actor && w.callId === event.callId,
  );
  const edits = (event.edits ?? []).filter(
    (edit) =>
      paths.includes(edit?.path) &&
      typeof edit.before === 'string' &&
      typeof edit.after === 'string',
  );
  const input = {
    actor: event.actor,
    callId: event.callId,
    paths,
    edits,
    actionId: event.actionId,
  };
  if (existing) {
    const matches = (a: WriteEdit, b: WriteEdit) =>
      a.path === b.path && a.before === b.before && a.after === b.after && a.change === b.change;
    if (
      !existing.conflict &&
      existing.actionId === input.actionId &&
      (existing.edits ?? []).length === edits.length &&
      (existing.edits ?? []).every((a) => edits.some((b) => matches(a, b)))
    )
      return;
    existing.edits =
      existing.actionId === input.actionId
        ? (existing.edits ?? []).filter((a) => edits.some((b) => matches(a, b)))
        : [];
    existing.conflict = true;
    return { status: 'conflict', gaps: ['同一写入调用的输入发生冲突'] };
  }
  const token = await delivery.captureWrite(workspace, input, snapshotOptions(task, options));
  if (event.findingIds?.length) token.findingIds = event.findingIds;
  task.pendingWrites.push(token);
}

export async function endWrite(
  task: Task,
  event: HookEvent,
  workspace: string,
): Promise<HookResult> {
  const matches = (w: WriteToken) =>
    w.actor === event.actor && w.callId === event.callId && w.workspace === workspace;
  const previous = task.writes.find(matches);
  if (previous) return { status: previous.success === event.success ? 'duplicate' : 'conflict' };
  const index = task.pendingWrites.findIndex(matches);
  if (index < 0) return { status: 'unavailable', gaps: ['写后事件缺少对应的写前记录'] };
  const completed = await delivery.observeWrite(workspace, task.pendingWrites[index], {
    success: event.success,
  });
  task.pendingWrites.splice(index, 1);
  task.writes.push(completed);
  return { status: 'registered' };
}

export async function currentDelivery(task: Task, workspace: string): Promise<CurrentDelivery> {
  const writes = [...task.writes, ...task.pendingWrites];
  const baseline = task.baseline;
  if (!baseline) throw new Error('Task baseline is unavailable');
  let result: Reconciliation | ComparisonReconciliation;
  let comparison: string;
  if (task.kind === 'review') {
    if (!('base' in baseline)) throw new Error('Review task requires a comparison baseline');
    result = await delivery.reconcileComparison(workspace, baseline);
    comparison = `${baseline.base} → ${baseline.target} @ ${task.createdAt}`;
  } else {
    if (!('layers' in baseline)) throw new Error('Edit task requires a snapshot baseline');
    comparison = `${task.root} @ ${task.createdAt}`;
    const worktrees = task.worktrees.map(({ workspace, baseline }) => ({
      baseline,
      writes: writes.filter((w) => w.workspace === workspace),
    }));
    result = await delivery.reconcile(
      workspace,
      baseline,
      writes.filter((w) => w.workspace === workspace),
      {
        dependencies: task.dependencies,
        worktrees,
        previousFragments: (task.actions ?? []).flatMap((a) => a.fragments),
      },
    );
  }
  const fragments: ScopedFragment[] = result.fragments
    .filter((f) => within(f.path, task.scope))
    .map((f) => {
      const fragment: ScopedFragment = {
        ...f,
        comparison,
      };
      const registrations = (task.guidance ?? []).filter(
        (g) => (g.actor === f.actor || g.stage === 'review') && within(f.path, [g.module]),
      );
      fragment.selections = registrations
        .filter((g) => g.rules?.length)
        .map(({ actor, module, policy, stage, rules, registeredAt, deliveredAt }) => ({
          actor,
          module,
          policy,
          stage,
          rules,
          registeredAt,
          deliveredAt,
        }));
      const rules = registrations.flatMap((g) => g.rules ?? []);
      const criteria = registrations.flatMap((g) =>
        (g.rules ?? []).map((rule) =>
          JSON.stringify([
            g.policy,
            rule.section,
            rule.version,
            rule.digest,
            rule.project,
            rule.exception,
            rule.kind,
          ]),
        ),
      );
      const contracts = Object.entries(f.dependencies ?? {}).sort(([a], [b]) => a.localeCompare(b));
      fragment.contract = createHash('sha256')
        .update(JSON.stringify([contracts, [...new Set(criteria)].sort()]))
        .digest('hex');
      fragment.clauses = [
        ...new Set(rules.map((rule) => rule.section).filter((section) => section !== undefined)),
      ];
      fragment.diagnosticClauses = [
        ...new Set(
          rules
            .filter((rule) => rule.kind === 'diagnostic')
            .map((rule) => rule.section)
            .filter((section) => section !== undefined),
        ),
      ];
      const write = writes.find(
        (w) =>
          w.actor === f.actor &&
          w.callId !== undefined &&
          f.callIds?.includes(w.callId) &&
          w.actionId &&
          w.actionId === f.actionId,
      );
      const action = task.actions?.find((a) => a.phase === 'fix' && a.id === write?.actionId);
      if (action && write) {
        const related = (task.findings ?? []).filter(
          (finding) =>
            action.findingIds.includes(finding.id) &&
            (write.findingIds?.includes(finding.id) ||
              (!write.findingIds?.length &&
                (finding.fragment.path === f.path ||
                  task.dependencies?.[finding.fragment.path]?.includes(f.path)))),
        );
        if (related.length) {
          fragment.fixActionId = action.id;
          fragment.findingIds = related.map((finding) => finding.id);
        }
      }
      return fragment;
    });
  // 已有发现只有在净变化确实撤销时才能关闭。交付来源不明时保留原片段供汇总。
  for (const action of task.actions ?? []) {
    for (const old of action.fragments) {
      if (
        within(old.path, task.scope) &&
        !fragments.some((f) => f.id === old.id) &&
        result.unknown?.some((f) => f.path === old.path || f.path === '*')
      ) {
        fragments.push({ ...old, unknown: true });
      }
    }
  }
  return {
    ...result,
    fragments,
    unknown: (result.unknown ?? []).filter(
      (f) => !validPath(f.path) || f.path === '*' || within(f.path, task.scope),
    ),
  };
}
