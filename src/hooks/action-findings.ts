import type {
  Action,
  ActionEvent,
  ActionFragment,
  ActionResult,
  ActionSummary,
  Finding,
  InitializedTask,
  Ledger,
} from './action-types.js';
import { applicabilityKnown, clauseVerified, key, reply, same, usable } from './action-evidence.js';

export const concerns = (finding: Finding, fragment: ActionFragment) =>
  fragment.id === finding.fragmentId ||
  (finding.fixActionId &&
    fragment.fixActionId === finding.fixActionId &&
    (fragment.findingIds?.includes(finding.id) ||
      (!fragment.findingIds && fragment.path === finding.fragment.path)));

export function summarize(task: Ledger, fragments: ActionFragment[]): ActionSummary {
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

export function disposition(
  task: InitializedTask,
  action: Action,
  event: ActionEvent,
): ActionResult {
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
