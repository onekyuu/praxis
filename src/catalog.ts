import type { EntryId, GuidanceId, Resource } from './contracts.js';

export const SKILL_RESOURCES = {
  develop: {
    kind: 'skill',
    id: 'skill:develop',
    entry: 'develop',
    source: 'content/skills/develop/SKILL.md',
  },
  review: {
    kind: 'skill',
    id: 'skill:review',
    entry: 'review',
    source: 'content/skills/review/SKILL.md',
  },
  debug: {
    kind: 'skill',
    id: 'skill:debug',
    entry: 'debug',
    source: 'content/skills/debug/SKILL.md',
  },
} satisfies Record<EntryId, Resource>;

const GUIDANCE_IDS: readonly GuidanceId[] = [
  'backend',
  'boundaries',
  'database',
  'design',
  'frontend',
  'implementation',
  'modules',
  'python',
  'react',
  'rust',
  'tdd',
  'typescript',
  'verification',
  'writing',
];

export const GUIDANCE_RESOURCES: readonly Resource[] = GUIDANCE_IDS.toSorted().map<Resource>(
  (guidance) => ({
    kind: 'guidance',
    id: `guidance:${guidance}`,
    guidance,
    source: `content/guidance/${guidance}.md`,
  }),
);
