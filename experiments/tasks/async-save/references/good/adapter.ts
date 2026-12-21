import type { Page, Save } from './sdk.js';
import { submit as original } from './initial.js';

export function submit(page: Page, save: Save) {
  return original(page, async (draft) => {
    try {
      await save(draft);
      return { ok: true };
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      return { ok: false, message: error.message };
    }
  });
}
