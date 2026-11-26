export type ClientId = 'codex' | 'claude-code';
export type EntryId =
  | 'debug'
  | 'develop'
  | 'investigate'
  | 'review'
  | 'setup-git'
  | 'setup-models'
  | 'setup-project'
  | 'verify';
export type WorkflowId =
  EntryId | 'index' | 'orchestration' | 'codex-models' | 'claude-code-models' | 'multi-model';

export type GuidanceId =
  | 'backend'
  | 'boundaries'
  | 'database'
  | 'design'
  | 'frontend'
  | 'implementation'
  | 'modules'
  | 'python'
  | 'react'
  | 'rust'
  | 'tdd'
  | 'typescript'
  | 'verification'
  | 'writing';

export interface Selection {
  readonly client: ClientId;
}

export type Resource = {
  readonly source: string;
  /** Shared Markdown links to this source when the selected client supplies a replacement. */
  readonly replacesSource?: string;
} & (
  | {
      readonly kind: 'skill';
      readonly id: `skill:${EntryId}`;
      readonly entry: EntryId;
    }
  | {
      readonly kind: 'guidance';
      readonly id: `guidance:${GuidanceId}`;
      readonly guidance: GuidanceId;
    }
  | {
      readonly kind: 'workflow';
      readonly id: `workflow:${WorkflowId}`;
      readonly workflow: WorkflowId;
    }
);

export type ResourceId = Resource['id'];

export interface ResolvedSelection {
  readonly selection: Selection;
  readonly entries: readonly EntryId[];
  readonly resources: readonly Resource[];
}

export type HostAction =
  'add-source' | 'install-plugin' | 'refresh-plugin' | 'uninstall-plugin' | 'remove-source';

export type IssueCode = 'UNKNOWN_CLIENT';

export interface Issue {
  readonly code: IssueCode;
  readonly path: readonly (string | number)[];
  readonly message: string;
}

export type Result<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: Issue };
