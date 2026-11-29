import { randomUUID } from 'node:crypto';

export interface FragmentIdentity {
  id: string;
  version: string;
  coverageVersion?: string;
  contract?: string;
  comparison?: string;
}
export interface ActionFragment extends FragmentIdentity {
  after?: string;
  actor?: string;
  path: string;
  clauses?: string[];
  diagnosticClauses?: string[];
  noApplicableReason?: string;
  unknown?: boolean;
  fixActionId?: string;
  findingIds?: string[];
  line?: number;
  layer?: string;
}
export interface ClauseEvidence {
  id: string;
  status: string;
  evidence?: string;
  kind?: string;
  version?: string;
}
export interface ActionCoverage extends FragmentIdentity {
  read?: boolean;
  clauses?: (ClauseEvidence | string)[];
}
export interface ReportFinding {
  id: string;
  fragmentId: string;
  message: string;
}
export interface Finding extends ReportFinding {
  actionId: string;
  fragment: ActionFragment;
  status: string;
  automatic: boolean;
  fixActionId?: string;
  correctedFragmentId?: string;
  reason?: string;
}
export interface DispositionResult {
  findingId: string;
  status: string;
  reason?: string;
  fragmentIds?: string[];
}
export interface ActionReport {
  coverage: ActionCoverage[];
  findings: ReportFinding[];
  conclusion: string;
  persisted?: boolean;
}
export interface ReportEvent {
  actionId?: string;
  actor: string;
  coverage?: ActionCoverage[];
  findings?: ReportFinding[];
  conclusion?: string;
}
export type ActionPhase = 'review' | 'fix' | 'recheck';
export interface Action {
  id: string;
  phase: ActionPhase;
  executor: string;
  fragments: ActionFragment[];
  findingIds: string[];
  status: 'pending' | 'completed' | 'closed';
  fixActionIds?: string[];
  expiresAt?: number;
  reports?: ActionReport[];
  conflicts?: string[];
  disposition?: DispositionResult[];
  collected?: boolean;
  closeReason?: string;
}
export interface ActionTask {
  id?: string;
  mode: string;
  actor: string;
  kind?: string;
  closed?: boolean;
  status?: string;
  actions?: Action[];
  findings?: Finding[];
}
interface Ledger {
  actions: Action[];
  findings: Finding[];
}
type InitializedTask = ActionTask & Ledger;
export interface ActionEvent extends ReportEvent {
  type: string;
  phase?: string;
  now?: number;
  executor?: string;
  expiresAt?: number;
  fragmentIds?: string[];
  findingIds?: string[];
  results?: DispositionResult[];
  visibleReports?: ReportEvent[];
  runningActors?: string[];
  canCollect?: boolean;
  keep?: string[];
  reason?: string;
  reportId?: string;
}
export interface ActionDispatch {
  actionId: string;
  phase: ActionPhase;
  executor: string;
  fragments: ActionFragment[];
  findingIds: string[];
}
export interface CollectDispatch {
  phase: 'collect';
  actionIds: string[];
}
export interface FragmentSummary extends FragmentIdentity {
  path: string;
  status: 'unknown' | 'reviewed' | 'unreviewed';
  passed: boolean;
  applicabilityKnown: boolean;
  applicableClauses: string[];
  verifiedClauses: string[];
  missingClauses: string[];
}
export interface ActionSummary {
  reviewed: string[];
  unreviewed: string[];
  unknown: string[];
  passed: string[];
  unresolved: Finding[];
  withdrawn: string[];
  fragments: FragmentSummary[];
  reports: (ActionReport & { actionId: string })[];
}
export interface ActionResult {
  status: 'expired' | 'unavailable' | 'duplicate' | 'registered' | 'conflict';
  actionId?: string;
  reusedActionIds?: string[];
  dispatch?: ActionDispatch | CollectDispatch;
  done?: boolean;
  summary?: ActionSummary;
}

function initialize(task: ActionTask): asserts task is InitializedTask {
  task.actions ??= [];
  task.findings ??= [];
}

const key = (fragment: FragmentIdentity) =>
  JSON.stringify([
    fragment.id,
    fragment.coverageVersion ?? fragment.version,
    fragment.contract ?? null,
    fragment.comparison ?? null,
  ]);
const exactKey = (fragment: FragmentIdentity) =>
  JSON.stringify([
    fragment.id,
    fragment.version,
    fragment.contract ?? null,
    fragment.comparison ?? null,
  ]);
const usable = (fragment: ActionFragment) => fragment.id && fragment.version && !fragment.unknown;
const reply = (status: ActionResult['status']): ActionResult => ({ status });
const concerns = (finding: Finding, fragment: ActionFragment) =>
  fragment.id === finding.fragmentId ||
  (finding.fixActionId &&
    fragment.fixActionId === finding.fixActionId &&
    (fragment.findingIds?.includes(finding.id) ||
      (!fragment.findingIds && fragment.path === finding.fragment.path)));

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
  if (phase !== 'review' && task.mode !== 'edit') return reply('unavailable');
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

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((name) => [name, canonical((value as Record<string, unknown>)[name])]),
    );
  return value;
}
const applicabilityKnown = (fragment: ActionFragment) =>
  Boolean(fragment.clauses?.length || fragment.noApplicableReason?.trim());
const clauseVerified = (fragment: ActionFragment, clause: ClauseEvidence | string, id: string) =>
  typeof clause !== 'string' &&
  clause.id === id &&
  ['verified', 'exception'].includes(clause.status) &&
  typeof clause.evidence === 'string' &&
  Boolean(clause.evidence.trim()) &&
  ((!(fragment.diagnosticClauses ?? []).includes(id) && clause.kind !== 'diagnostic') ||
    clause.version === fragment.version);

const same = (left: unknown, right: unknown) =>
  JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));

function receiveReport(task: Ledger, action: Action, event: ReportEvent): ActionResult {
  if (action.phase === 'fix') return reply('conflict');
  const incoming = {
    coverage: (event.coverage ?? []).map((item) => {
      const snapshot = action.fragments.find((fragment) => exactKey(fragment) === exactKey(item));
      const { coverageVersion, ...record } = item;
      return snapshot?.coverageVersion
        ? { ...record, coverageVersion: snapshot.coverageVersion }
        : record;
    }),
    findings: event.findings ?? [],
    conclusion: event.conclusion ?? '',
  };
  action.reports ??= [];
  if (action.reports.some((report) => same(report, incoming))) return reply('duplicate');
  action.conflicts ??= [];
  let conflict = false;
  for (const previous of action.reports) {
    for (const item of incoming.coverage) {
      const old = previous.coverage.find(
        (entry) =>
          entry.id === item.id &&
          (exactKey(entry) === exactKey(item) ||
            !action.fragments.some((fragment) => exactKey(fragment) === exactKey(entry)) ||
            !action.fragments.some((fragment) => exactKey(fragment) === exactKey(item))),
      );
      const findingsChanged =
        old &&
        !same(
          previous.findings
            .filter((finding) => finding.fragmentId === item.id)
            .sort((a, b) => a.id.localeCompare(b.id)),
          incoming.findings
            .filter((finding) => finding.fragmentId === item.id)
            .sort((a, b) => a.id.localeCompare(b.id)),
        );
      if (old && (!same(old, item) || findingsChanged)) {
        const snapshots = action.fragments.filter(
          (fragment) =>
            exactKey(fragment) === exactKey(item) || exactKey(fragment) === exactKey(old),
        );
        for (const snapshot of snapshots)
          if (!action.conflicts.includes(key(snapshot))) action.conflicts.push(key(snapshot));
        conflict = true;
      }
    }
  }
  for (const item of incoming.findings) {
    const fragment = action.fragments.find((f) => f.id === item.fragmentId);
    if (!item.id || !fragment) continue;
    const old = task.findings.find((finding) => finding.id === item.id);
    if (old) {
      if (old.fragmentId !== item.fragmentId || old.message !== item.message) {
        action.conflicts.push(key(fragment));
        conflict = true;
      }
      continue;
    }
    task.findings.push({
      ...structuredClone(item),
      actionId: action.id,
      fragment: structuredClone(fragment),
      status: 'unresolved',
      automatic:
        action.phase === 'review' &&
        incoming.coverage.some(
          (coverage) => exactKey(coverage) === exactKey(fragment) && coverage.read === true,
        ),
    });
  }
  action.reports.push(structuredClone(incoming));
  action.status = 'completed';
  if (action.phase === 'recheck') {
    for (const finding of task.findings.filter((item) => action.findingIds.includes(item.id))) {
      const fragment = action.fragments.find((item) => concerns(finding, item));
      const checked = incoming.coverage.find(
        (item) => fragment && exactKey(item) === exactKey(fragment) && item.read === true,
      );
      const clausesComplete =
        checked &&
        fragment &&
        applicabilityKnown(fragment) &&
        (fragment.clauses ?? []).every((id) =>
          checked.clauses?.some((clause) => clauseVerified(fragment, clause, id)),
        );
      if (
        !conflict &&
        clausesComplete &&
        !incoming.findings.some((item) => item.fragmentId === fragment?.id)
      )
        finding.status = 'resolved';
    }
  }
  return reply(conflict ? 'conflict' : 'registered');
}

function summarize(task: Ledger, fragments: ActionFragment[]): ActionSummary {
  const result: ActionSummary = {
    reviewed: [],
    unreviewed: [],
    unknown: [],
    passed: [],
    unresolved: [],
    withdrawn: [],
    fragments: [],
    reports: [],
  };
  for (const action of task.actions) {
    for (const report of action.reports ?? [])
      result.reports.push({ actionId: action.id, ...report });
  }
  result.unresolved = task.findings.filter(
    (finding) =>
      finding.status !== 'resolved' &&
      finding.status !== 'exception' &&
      fragments.some((fragment) => concerns(finding, fragment)),
  );
  result.withdrawn = [
    ...new Set(
      task.actions
        .flatMap((action) => action.fragments.map((fragment) => fragment.id))
        .filter(
          (id) =>
            !fragments.some(
              (fragment) =>
                fragment.id === id ||
                task.findings.some(
                  (finding) => finding.fragmentId === id && concerns(finding, fragment),
                ),
            ),
        ),
    ),
  ];
  for (const fragment of fragments) {
    const actions = task.actions.filter((action) =>
      action.fragments.some((old) => key(old) === key(fragment)),
    );
    const coverage = actions.flatMap((action) =>
      (action.reports ?? []).flatMap((report) =>
        report.coverage.filter((item) => item.id === fragment.id),
      ),
    );
    const valid = coverage.filter((item) => key(item) === key(fragment) && item.read === true);
    const conflicted = actions.some((action) => action.conflicts?.includes(key(fragment)));
    const status =
      !usable(fragment) || conflicted || (coverage.length && !valid.length)
        ? 'unknown'
        : valid.length
          ? 'reviewed'
          : 'unreviewed';
    const applicableClauses = fragment.clauses ?? [];
    const verifiedClauses = applicableClauses.filter((id) =>
      valid.some((item) => item.clauses?.some((clause) => clauseVerified(fragment, clause, id))),
    );
    const missingClauses = applicableClauses.filter((id) => !verifiedClauses.includes(id));
    const passed =
      status === 'reviewed' &&
      applicabilityKnown(fragment) &&
      !missingClauses.length &&
      !result.unresolved.some((finding) => concerns(finding, fragment));
    result[status].push(fragment.id);
    if (passed) result.passed.push(fragment.id);
    result.fragments.push({
      id: fragment.id,
      path: fragment.path,
      version: fragment.version,
      contract: fragment.contract,
      comparison: fragment.comparison,
      status,
      passed,
      applicabilityKnown: applicabilityKnown(fragment),
      applicableClauses,
      verifiedClauses,
      missingClauses,
    });
  }
  return result;
}

function disposition(task: InitializedTask, action: Action, event: ActionEvent): ActionResult {
  if (action.phase !== 'fix' || task.mode !== 'edit') return reply('conflict');
  const results = event.results ?? [];
  if (action.disposition) {
    if (same(action.disposition, results)) return reply('duplicate');
    for (const result of results) {
      const finding = task.findings.find(
        (item) => item.id === result.findingId && action.findingIds.includes(item.id),
      );
      if (
        finding &&
        !same(
          action.disposition.find((item) => item.findingId === finding.id),
          result,
        )
      ) {
        finding.status = 'unresolved';
        finding.reason = 'Conflicting disposition';
      }
    }
    return reply('conflict');
  }
  for (const result of results) {
    const finding = task.findings.find(
      (item) => item.id === result.findingId && action.findingIds.includes(item.id),
    );
    if (
      !finding ||
      !['fixed', 'unresolved', 'exception'].includes(result.status) ||
      !result.reason?.trim()
    )
      return reply('conflict');
  }
  for (const result of results) {
    const finding = task.findings.find((item) => item.id === result.findingId)!;
    finding.status = result.status;
    finding.reason = result.reason;
  }
  action.disposition = structuredClone(results);
  action.status = 'completed';
  return reply('registered');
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
  const collect = [];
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
  if (action.phase === 'fix' && task.mode !== 'edit') return reply('expired');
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
