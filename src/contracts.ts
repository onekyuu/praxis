export type ClientId = 'codex';
export type SkillId = 'develop' | 'review' | 'debug';
export type WorkflowId = 'develop' | 'review' | 'debug';
export type EntryId = 'develop' | 'review' | 'debug';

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
  readonly skills: readonly SkillId[];
  readonly workflows: readonly WorkflowId[];
}

export type Resource =
  | {
      readonly kind: 'skill';
      readonly id: `skill:${EntryId}`;
      readonly entry: EntryId;
      readonly source: string;
    }
  | {
      readonly kind: 'guidance';
      readonly id: `guidance:${GuidanceId}`;
      readonly guidance: GuidanceId;
      readonly source: string;
    };

export type ResourceId = Resource['id'];

export interface ResolvedSelection {
  readonly selection: Selection;
  readonly entries: readonly EntryId[];
  readonly resources: readonly Resource[];
}

export type IssueCode = 'UNKNOWN_CLIENT' | 'UNKNOWN_SKILL' | 'UNKNOWN_WORKFLOW' | 'EMPTY_SELECTION';

export interface Issue {
  readonly code: IssueCode;
  readonly path: readonly (string | number)[];
  readonly message: string;
}

export type Result<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: Issue };
