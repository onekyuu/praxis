import type {
  ActionEvent,
  ActionFragment,
  ActionResult,
  ActionSummary,
  ActionTask,
} from './actions.js';
import type {
  Comparison,
  ComparisonOptions,
  Fragment,
  Snapshot,
  SnapshotOptions,
  UnknownFragment,
  WriteEdit,
  WriteRecord,
  WriteToken,
} from './delivery.js';
import type {
  GuidanceEvent,
  GuidanceTask,
  GuidanceRegistration,
  guidanceGaps,
} from './guidance.js';
import type { ClosedTask, Session, StoreOptions } from './store.js';

export type Mode = 'question' | 'review' | 'edit';
export interface Task<B = Snapshot | Comparison> extends ActionTask, GuidanceTask {
  root: string;
  mode: Mode;
  kind: Mode;
  closed?: false;
  scope: string[];
  turn: string;
  turns: string[];
  tokens: {
    token: string;
    issued: string;
    actionId?: string;
    actionIds: string[];
    turn?: string;
  }[];
  suspended?: boolean;
  baseline?: B;
  comparison?: ComparisonOptions;
  dependencies?: Record<string, string[]>;
  workers: { actor: string; delegationId: string; workspace: string }[];
  worktrees: { workspace: string; baseline: Snapshot }[];
  pendingWrites: WriteToken[];
  writes: WriteRecord[];
  gaps: string[];
  stops: string[];
  createdAt: number;
}

export type TaskSession = Session<Task | ClosedTask>;
export interface Target {
  path: string;
  module: string;
  policy?: string;
}
export interface HookEvent extends ActionEvent, GuidanceEvent {
  allowFix?: boolean;
  workspace: string;
  session: string;
  root: string;
  turn: string;
  relation?: string;
  mode?: Mode;
  scope?: string[];
  worker?: string;
  delegationId?: string;
  worktree?: string;
  eventId?: string;
  token?: string;
  callId?: string;
  targets?: (Target | null)[];
  edits?: WriteEdit[];
  comparison?: ComparisonOptions;
  dependencies?: Record<string, string[]>;
  success?: boolean;
}

export interface HookOptions extends StoreOptions {
  snapshot?: SnapshotOptions;
}
export type ScopedFragment = ActionFragment &
  Partial<Fragment> & {
    selections?: GuidanceRegistration[];
  };

export interface HookSummary extends ActionSummary {
  guidanceGaps: ReturnType<typeof guidanceGaps>;
  gaps: string[];
  unknownDelivery: UnknownFragment[];
  reverted: string[];
  drift?: { comparison?: ComparisonOptions; invalidated: string[]; added: Fragment[] };
}

export interface HookResult extends Omit<ActionResult, 'summary'> {
  summary?: HookSummary;
  gaps?: string[];
  delivered?: boolean;
  deliveredAt?: number | null;
  remind?: string[];
  token?: string;
  fragments?: ScopedFragment[];
  visibleReports?: ActionEvent['visibleReports'];
}
