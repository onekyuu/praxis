import type { Page, Save } from './sdk.js';

export async function saveTeam(page: Page, save: Save) {
  page.saving = true;
  page.notice = '';
  await save(page.draft);
  page.draft = '';
  page.notice = '已保存';
  page.saving = false;
}
