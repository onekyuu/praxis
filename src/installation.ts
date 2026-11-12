import { GUIDANCE_RESOURCES, SKILL_RESOURCES } from './catalog.js';
import type { ResolvedSelection, Result, Selection } from './contracts.js';

export type SelectResources = (selection: Selection) => Result<ResolvedSelection>;

export const selectResources: SelectResources = (selection) => {
  if (selection.client !== 'codex') {
    return {
      ok: false,
      error: {
        code: 'UNKNOWN_CLIENT',
        path: ['client'],
        message: '当前仅支持 Codex。',
      },
    };
  }
  const entries = [...selection.skills, ...selection.workflows];
  const skillResources = entries.toSorted().map((entry) => SKILL_RESOURCES[entry]);

  return {
    ok: true,
    value: {
      selection,
      entries,
      resources: [...GUIDANCE_RESOURCES, ...skillResources],
    },
  };
};
