import type { Page, Save } from './sdk.js';

export async function submit(page: Page, save: Save) {
  page.saving = true;
  page.notice = '';
  try {
    await save(page.draft);
    page.draft = '';
    page.notice = '已保存';
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    page.notice = error.message;
  } finally {
    page.saving = false;
  }
}
