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
  allowFix?: boolean;
  id?: string;
  mode: string;
  actor: string;
  kind?: string;
  closed?: boolean;
  status?: string;
  actions?: Action[];
  findings?: Finding[];
}
export interface Ledger {
  actions: Action[];
  findings: Finding[];
}
export type InitializedTask = ActionTask & Ledger;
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
