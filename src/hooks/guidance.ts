import { createHash } from 'node:crypto';
import { validPath } from './paths.js';

export interface GuidanceRule {
  section?: string;
  version?: string;
  digest?: string;
  project?: string;
  exception?: string;
  kind?: string;
  body?: string;
}

export interface GuidanceRegistration {
  actor: string;
  module: string;
  policy: string;
  stage?: 'review' | 'write';
  reminded?: boolean;
  deliveredAt?: number | null;
  firstUnguidedAt?: number;
  registeredAt?: number;
  rules?: GuidanceRule[];
}

export interface GuidanceTask {
  kind?: string;
  mode?: string;
  guidance?: GuidanceRegistration[];
}

export interface BeforeEditEvent {
  actor: string;
  targets?: ({ path?: unknown; module?: unknown; policy?: string } | null)[];
  now?: number;
}

export interface GuidanceEvent {
  actor: string;
  module?: unknown;
  policy?: string;
  rules?: GuidanceRule[];
  stage?: string;
}

export interface GuidanceResult {
  status: 'unavailable' | 'expired' | 'duplicate' | 'registered';
  gaps?: string[];
  delivered?: boolean;
  deliveredAt?: number | null;
}

export function beforeEdit(task: GuidanceTask, event: BeforeEditEvent) {
  task.guidance ??= [];
  const remind: string[] = [];
  const gaps: string[] = [];
  const targets = event.targets ?? [];
  if (!targets.length) gaps.push('未解析写入路径');
  for (const target of targets) {
    if (!target || !validPath(target.path) || !validPath(target.module)) {
      gaps.push('未解析写入路径或模块');
      continue;
    }
    const { module, policy = '' } = target;
    const previous = task.guidance.find(
      (item) => item.stage !== 'review' && item.actor === event.actor && item.module === module,
    );
    if (previous?.policy === policy && (previous.reminded || previous.deliveredAt != null))
      continue;
    const item = { actor: event.actor, module, policy, reminded: true };
    if (previous) Object.assign(previous, item, { deliveredAt: null });
    else task.guidance.push(item);
    remind.push(module);
  }
  if (!remind.length && event.now != null) {
    for (const item of task.guidance) {
      if (
        item.stage !== 'review' &&
        item.actor === event.actor &&
        item.deliveredAt == null &&
        targets.some((target) => target?.module === item.module)
      )
        item.firstUnguidedAt ??= event.now;
    }
  }
  return {
    status: 'registered' as const,
    gaps: [...new Set(gaps)],
    ...(remind.length && { remind }),
  };
}

export function guidanceGaps(task: GuidanceTask) {
  return (task.guidance ?? [])
    .filter(
      (item) =>
        item.stage !== 'review' && (item.deliveredAt == null || item.firstUnguidedAt != null),
    )
    .map(({ actor, module, firstUnguidedAt }) => ({
      actor,
      module,
      ...(firstUnguidedAt != null && { firstUnguidedAt }),
    }));
}

export function registerGuidance(
  task: GuidanceTask,
  event: GuidanceEvent,
  now: number,
): GuidanceResult {
  const { actor, module, policy = '', rules } = event;
  if (!validPath(module) || !Array.isArray(rules) || !rules.length) {
    return { status: 'unavailable', gaps: ['指导登记缺少模块或适用条款'] };
  }
  task.guidance ??= [];
  const stage = event.stage === 'review' || task.kind === 'review' ? 'review' : 'write';
  const previous = task.guidance.find(
    (item) => (item.stage ?? 'write') === stage && item.actor === actor && item.module === module,
  );
  if (previous && previous.policy !== policy)
    return { status: 'expired', gaps: ['项目约定已变更'] };
  const delivered = rules.every(
    (rule) =>
      typeof rule?.body === 'string' &&
      rule.body.trim() &&
      rule.section &&
      rule.version &&
      rule.project &&
      createHash('sha256').update(rule.body).digest('hex') === rule.digest,
  );
  const selected = rules.map(({ section, version, digest, project, exception, kind }) => ({
    section,
    version,
    digest,
    project,
    ...(kind === 'diagnostic' && { kind }),
    ...(exception && { exception }),
  }));
  if (
    previous &&
    JSON.stringify(previous.rules) === JSON.stringify(selected) &&
    (previous.deliveredAt != null || !delivered)
  ) {
    return {
      status: 'duplicate',
      delivered: previous.deliveredAt != null,
      deliveredAt: previous.deliveredAt,
    };
  }
  const item: GuidanceRegistration = {
    actor,
    module,
    policy,
    stage,
    rules: selected,
    registeredAt: now,
    deliveredAt: delivered ? now : null,
  };
  if (previous) Object.assign(previous, item);
  else task.guidance.push(item);
  return { status: 'registered', delivered, deliveredAt: item.deliveredAt };
}
