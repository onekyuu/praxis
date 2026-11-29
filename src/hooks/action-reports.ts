import type { Action, ActionResult, Ledger, ReportEvent } from './action-types.js';
import {
  applicabilityKnown,
  clauseVerified,
  exactKey,
  key,
  reply,
  same,
} from './action-evidence.js';
import { concerns } from './action-findings.js';

export function receiveReport(task: Ledger, action: Action, event: ReportEvent): ActionResult {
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
