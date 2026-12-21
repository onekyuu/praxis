export interface Page {
  draft: string;
  saving: boolean;
  notice: string;
}

export type Save = (draft: string) => Promise<{ ok: true } | { ok: false; message: string }>;
