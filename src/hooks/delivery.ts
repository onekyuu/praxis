import type { FragmentBase } from './delivery-hunks.js';

export interface SnapshotOptions {
  maxFiles?: number;
  maxFileBytes?: number;
  maxSnapshotBytes?: number;
  maxReadBytes?: number;
  paths?: string[];
  scope?: string[];
  dependencies?: Record<string, string[]>;
}
export interface SnapshotSettings extends SnapshotOptions {
  maxFiles: number;
  maxFileBytes: number;
  maxSnapshotBytes: number;
  maxReadBytes: number;
}
export interface FileRecord {
  hash?: string;
  size?: number;
  content?: string;
  unavailable?: string;
}
export type FileRecords = Record<string, FileRecord | null | undefined>;
export interface SnapshotLayers {
  worktree: FileRecords;
  [layer: string]: FileRecords | undefined;
}
export interface Hunk {
  before: string;
  after: string;
  oldStart: number;
  newStart: number;
}
export interface UnknownFragment extends Partial<Hunk> {
  path: string;
  reason: string;
  layer?: string;
}
export interface Snapshot {
  workspace: string;
  git: string | null;
  commonDir: string | null;
  head: string | null;
  options: SnapshotSettings;
  layers: SnapshotLayers;
  unknown: UnknownFragment[];
}
export interface WriteEdit {
  path: string;
  before: string;
  after: string;
  change?: string;
}
export interface WriteInput {
  actor?: string;
  callId?: string;
  actionId?: string;
  paths?: string[];
  edits?: WriteEdit[];
  options?: SnapshotOptions;
  executionObserved?: boolean;
  success?: boolean;
  findingIds?: string[];
  conflict?: boolean;
}
export interface WriteToken extends WriteInput {
  workspace: string;
  before: Snapshot;
  after?: Snapshot;
}
export interface WriteRecord extends WriteToken {
  after: Snapshot;
}
export interface Fragment extends FragmentBase {
  fileVersion: string;
  dependencies: Record<string, string>;
  coverageVersion: string;
}
export interface ReconcileOptions extends SnapshotOptions {
  worktrees?: { baseline?: Snapshot; writes?: WriteToken[] }[];
  previousFragments?: Pick<Fragment, 'id' | 'path'>[];
}
export interface Reconciliation {
  fragments: Fragment[];
  unknown: UnknownFragment[];
  reverted: string[];
  snapshot: Snapshot;
}
export interface ComparisonOptions extends SnapshotOptions {
  base?: string;
  target?: string;
  currentDelivery?: boolean;
}
export interface Comparison {
  workspace: string;
  base: string;
  target: string;
  currentDelivery: boolean;
  fragments: Fragment[];
  unknown: UnknownFragment[];
  snapshot: Snapshot;
  baseSnapshot: FileRecords;
}
export interface ComparisonReconciliation {
  fragments: Fragment[];
  unknown: UnknownFragment[];
  invalidated: string[];
  added: Fragment[];
  snapshot: Snapshot;
}

export { captureBaseline, captureWrite, observeWrite } from './delivery-snapshot.js';
export { reconcile } from './delivery-attribution.js';
export { captureComparison, reconcileComparison } from './delivery-comparison.js';
