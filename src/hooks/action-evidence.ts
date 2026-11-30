import type {
  ActionFragment,
  ActionResult,
  ClauseEvidence,
  FragmentIdentity,
} from './action-types.js';

export const key = (fragment: FragmentIdentity) =>
  JSON.stringify([
    fragment.id,
    fragment.coverageVersion ?? fragment.version,
    fragment.contract ?? null,
    fragment.comparison ?? null,
  ]);
export const exactKey = (fragment: FragmentIdentity) =>
  JSON.stringify([
    fragment.id,
    fragment.version,
    fragment.contract ?? null,
    fragment.comparison ?? null,
  ]);
export const usable = (fragment: ActionFragment) =>
  fragment.id && fragment.version && !fragment.unknown;
export const reply = (status: ActionResult['status']): ActionResult => ({ status });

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
export const applicabilityKnown = (fragment: ActionFragment) =>
  Boolean(fragment.clauses?.length || fragment.noApplicableReason?.trim());
export const clauseVerified = (
  fragment: ActionFragment,
  clause: ClauseEvidence | string,
  id: string,
) =>
  typeof clause !== 'string' &&
  clause.id === id &&
  ['verified', 'exception'].includes(clause.status) &&
  typeof clause.evidence === 'string' &&
  Boolean(clause.evidence.trim()) &&
  ((!(fragment.diagnosticClauses ?? []).includes(id) && clause.kind !== 'diagnostic') ||
    clause.version === fragment.version);

export const same = (left: unknown, right: unknown) =>
  JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));
