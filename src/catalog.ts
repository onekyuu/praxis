import type { EntryId, GuidanceId, Resource, WorkflowId } from './contracts.js';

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
  investigate: {
    kind: 'skill',
    id: 'skill:investigate',
    entry: 'investigate',
    source: 'content/skills/investigate/SKILL.md',
  },
  verify: {
    kind: 'skill',
    id: 'skill:verify',
    entry: 'verify',
    source: 'content/skills/verify/SKILL.md',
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

export function workflowResources(entries: readonly EntryId[]): readonly Resource[] {
  const workflows: readonly WorkflowId[] = ['index', ...entries];
  return workflows.map((workflow) => ({
    kind: 'workflow',
    id: `workflow:${workflow}`,
    workflow,
    source: `content/workflows/${workflow === 'index' ? 'README' : workflow}.md`,
  }));
}
