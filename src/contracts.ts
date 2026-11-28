export type ClientId = 'codex' | 'claude-code';
export type EntryId = 'source-guidance' | 'source-review';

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
  | 'testing'
  | 'typescript'
  | 'verification'
  | 'writing';

export interface Selection {
  readonly client: ClientId;
}

export type Resource = {
  readonly source: string;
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
