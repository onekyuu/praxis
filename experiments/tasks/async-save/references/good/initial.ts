import type { Page } from './sdk.js';

type Save = (draft: string) => Promise<{ ok: true } | { ok: false; message: string }>;

export async function submit(page: Page, save: Save) {
  page.saving = true;
  page.notice = '';
  const result = await save(page.draft);
  if (result.ok) page.draft = '';
  page.notice = result.ok ? '已保存' : result.message;
  page.saving = false;
}
