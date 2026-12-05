import { isClientId } from './contracts.js';
import type {
  EntryId,
  GuidanceId,
  ResolvedSelection,
  Resource,
  Result,
  Selection,
} from './contracts.js';

const ENTRIES = ['source-guidance', 'source-review'] as const satisfies readonly EntryId[];

const SKILL_RESOURCES = ENTRIES.map<Resource>((entry) => ({
  kind: 'skill',
  id: `skill:${entry}`,
  entry,
  source: `content/skills/${entry}/SKILL.md`,
}));

const GUIDANCE_IDS: readonly GuidanceId[] = [
  'backend',
  'boundaries',
  'css',
  'database',
  'design',
  'frontend',
  'implementation',
  'modules',
  'python',
  'react',
  'rust',
  'testing',
  'typescript',
  'verification',
  'writing',
];

const GUIDANCE_RESOURCES: readonly Resource[] = GUIDANCE_IDS.toSorted().map<Resource>(
  (guidance) => ({
    kind: 'guidance',
    id: `guidance:${guidance}`,
    guidance,
    source: `content/guidance/${guidance}.md`,
  }),
);

export type SelectResources = (selection: Selection) => Result<ResolvedSelection>;

export const selectResources: SelectResources = (selection) => {
  if (!isClientId(selection.client)) {
    return {
      ok: false,
      error: {
        code: 'UNKNOWN_CLIENT',
        path: ['client'],
        message: '支持的客户端为 Codex、Claude Code 和 Pi。',
      },
    };
  }

  return {
    ok: true,
    value: { selection, entries: ENTRIES, resources: [...GUIDANCE_RESOURCES, ...SKILL_RESOURCES] },
  };
};
