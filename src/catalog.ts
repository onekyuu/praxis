import type {
  EntryId,
  GuidanceId,
  ResolvedSelection,
  Resource,
  Result,
  Selection,
  WorkflowId,
} from './contracts.js';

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
  'setup-git': {
    kind: 'skill',
    id: 'skill:setup-git',
    entry: 'setup-git',
    source: 'content/skills/setup-git/SKILL.md',
  },
  'setup-models': {
    kind: 'skill',
    id: 'skill:setup-models',
    entry: 'setup-models',
    source: 'content/skills/setup-models/SKILL.md',
  },
  'setup-project': {
    kind: 'skill',
    id: 'skill:setup-project',
    entry: 'setup-project',
    source: 'content/skills/setup-project/SKILL.md',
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
  const workflows: readonly WorkflowId[] = [
    'index',
    'orchestration',
    'codex-models',
    'multi-model',
    ...entries,
  ];
  return workflows.map((workflow) => ({
    kind: 'workflow',
    id: `workflow:${workflow}`,
    workflow,
    source: `content/workflows/${workflow === 'index' ? 'README' : workflow}.md`,
  }));
}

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

  const entries = Object.values(SKILL_RESOURCES)
    .map((resource) => resource.entry)
    .toSorted();
  const skillResources = entries.map((entry) => SKILL_RESOURCES[entry]);

  return {
    ok: true,
    value: {
      selection,
      entries,
      resources: [...GUIDANCE_RESOURCES, ...skillResources, ...workflowResources(entries)],
    },
  };
};
