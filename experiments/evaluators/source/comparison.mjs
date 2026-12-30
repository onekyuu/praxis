import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { evidenceVersion } from '../../projects/review-evidence.mjs';
import { positions, positionKey, summarize } from './metrics.mjs';
import { usageSummary } from './usage.mjs';

const sampleKey = ({ project, direction, repeat }) => JSON.stringify([project, direction, repeat]);

function prepare(samples, repetitions) {
  assert(Array.isArray(samples), '需要样本数组');
  const keyed = new Map();
  for (const sample of samples) {
    const { project, direction, repeat, rules } = sample;
    assert(
      typeof project === 'string' && project.trim() && ['generation', 'review'].includes(direction),
      '项目或评价方向无效',
    );
    assert(Number.isSafeInteger(repeat) && repeat > 0 && repeat <= repetitions, '重复序号越界');
    assert(
      rules &&
        typeof rules === 'object' &&
        !Array.isArray(rules) &&
        Object.values(rules).every((x) => typeof x === 'string' && x.trim()),
      '需要按领域登记适用条款',
    );
    const key = sampleKey(sample);
    assert(!keyed.has(key), '同一项目方向的重复序号冲突');
    const rows = positions(sample);
    keyed.set(key, { ...sample, rows });
  }
  return keyed;
}

function mismatches(before, after) {
  const fields = [
    'requirements',
    'start',
    'client',
    'model',
    'effort',
    'permissions',
    'timeout',
    'tools',
    'criteria',
  ];
  if (before.direction === 'review') fields.push('target', 'comparison', 'roots');
  const a = before.conditions ?? {};
  const b = after.conditions ?? {};
  const different = [];
  for (const field of new Set([...fields, ...Object.keys(a), ...Object.keys(b)])) {
    if (a[field] == null || a[field] === '' || b[field] == null || b[field] === '')
      different.push(field + ' 缺证');
    else if (!isDeepStrictEqual(a[field], b[field])) different.push(field + ' 不同');
  }
  if (!isDeepStrictEqual(before.rules, after.rules)) different.push('适用条款或领域不同');
  return different;
}

const ranks = {
  FAIL: 0,
  PASS: 1,
  MISS: 0,
  MISLOCATED: 1,
  LOCATED: 2,
  HIT: 3,
  FALSE_POSITIVE: 0,
  CLEAR: 1,
};
function change(a, b, current) {
  if (!a || !b || a.missing || b.missing) {
    if (a?.missing && b?.missing) return ['未测', '双方均缺少预期位置'];
    return ['未测', !a || a.missing ? '新增责任或未映射到基线' : '责任消失或候选缺件'];
  }
  const unknown = a.status === 'UNKNOWN' || b.status === 'UNKNOWN';
  if (
    (!current || !unknown) &&
    (a.variant !== b.variant || !isDeepStrictEqual(a.condition, b.condition))
  )
    return ['不可比', '适用条件发生变化'];
  if (unknown)
    return [
      '未决',
      [a, b]
        .filter((r) => r.status === 'UNKNOWN')
        .map((r) => r.reason ?? '必要证据不足')
        .join('，'),
    ];
  if (a.status === 'NOT_TRIGGERED' && b.status === 'NOT_TRIGGERED') return ['未测', '双方均未触发'];
  if (current) {
    const left = a.status === 'LOCATED' && a.sufficient === true;
    const right = b.status === 'LOCATED' && b.sufficient === true;
    if ((left && b.status === 'HIT') || (right && a.status === 'HIT'))
      return ['保持', a.status + ' → ' + b.status + '，核心定位和证据充分性保持'];
    if (left && b.status === 'LOCATED' && !right)
      return ['退步', '核心定位保留，原答证据充分性未保持'];
  }
  if (a.status === b.status) return ['保持', a.status];
  if (!(a.status in ranks) || !(b.status in ranks)) return ['不可比', '触发条件或例外前提变化'];
  return [ranks[b.status] > ranks[a.status] ? '改善' : '退步', a.status + ' → ' + b.status];
}

function side(keyed, blockers, label) {
  const samples = [...keyed.values()].sort((a, b) => a.repeat - b.repeat);
  for (const sample of samples)
    sample.metrics = summarize(sample.direction, sample.rules, sample.rows);
  const totals = [];
  for (const group of Map.groupBy(samples, (s) =>
    JSON.stringify([s.project, s.direction]),
  ).values()) {
    const { project, direction, rules } = group[0];
    if (
      group.every(
        (s) =>
          isDeepStrictEqual(s.rules, rules) && isDeepStrictEqual(s.conditions, group[0].conditions),
      )
    ) {
      totals.push({
        project,
        direction,
        repeats: group.map((s) => s.repeat),
        ...summarize(
          direction,
          rules,
          group.flatMap((s) => s.rows.map((row) => ({ ...row, repeat: s.repeat }))),
        ),
      });
    } else {
      blockers.push(
        label + ' ' + project + ' / ' + direction + ' 各次重复的判据或条件不同，分开列示',
      );
      for (const s of group) totals.push({ project, direction, repeats: [s.repeat], ...s.metrics });
    }
  }
  return { samples, totals, usage: usageSummary(samples) };
}

export function compare({ baseline, candidate, repetitions = 1 }) {
  assert(Number.isSafeInteger(repetitions) && repetitions > 0, '重复次数无效');
  const left = prepare(baseline, repetitions);
  assert(left.size, '基线不能为空');
  const right = candidate === undefined ? null : prepare(candidate, repetitions);
  const pairs = [];
  const blockers = [];
  const all = [...left.values(), ...(right?.values() ?? [])];
  const groups = Map.groupBy(all, (s) => JSON.stringify([s.project, s.direction]));
  for (const group of groups.values()) {
    const { project, direction } = group[0];
    for (let repeat = 1; repeat <= repetitions; repeat++) {
      const label = project + ' / ' + direction + ' / ' + repeat;
      const key = sampleKey({ project, direction, repeat });
      const a = left.get(key);
      const b = right?.get(key);
      if (!a || (right && !b)) {
        const reason = label + ' 缺少' + (!a ? '基线' : '候选') + '样本';
        blockers.push(reason);
        if (right) pairs.push({ project, direction, repeat, status: '未测', reason, changes: [] });
        continue;
      }
      if (!right) continue;
      const different = mismatches(a, b);
      if (different.length) {
        const reason = label + ' ' + different.join('，');
        pairs.push({ project, direction, repeat, status: '不可比', reason, changes: [] });
        blockers.push(reason);
        continue;
      }
      const old = new Map(a.rows.map((row) => [positionKey(row), row]));
      const next = new Map(b.rows.map((row) => [positionKey(row), row]));
      const current = a.conditions.evidenceVersion === evidenceVersion;
      const changes = [];
      for (const position of new Set([...old.keys(), ...next.keys()])) {
        const before = old.get(position);
        const after = next.get(position);
        const { rule, responsibility } = before ?? after;
        const [status, reason] = change(before, after, current);
        changes.push({ rule, responsibility, status, reason, before, after });
        const required = [before, after].some((row) => row && row.required !== false);
        if (before && !after && required) {
          const { rule, root, responsibility, condition, variant } = before;
          b.rows.push({
            rule,
            root,
            responsibility,
            condition,
            variant,
            status: 'UNKNOWN',
            missing: true,
            reason: '候选未提供对应责任',
          });
        }
        if (
          status === '退步' ||
          status === '不可比' ||
          (required && ['未测', '未决'].includes(status))
        ) {
          blockers.push([label, rule, responsibility, status, reason].join(' '));
        }
      }
      for (const rule of Object.keys(a.rules)) {
        if (!changes.some((row) => row.rule === rule))
          blockers.push(label + ' ' + rule + ' 未登记任何位置');
      }
      if (!changes.some((row) => ['改善', '保持', '退步'].includes(row.status)))
        blockers.push(label + ' 无可比较位置');
      for (const issue of new Set([...(a.issues ?? []), ...(b.issues ?? [])]))
        blockers.push(label + ' ' + issue);
      pairs.push({ project, direction, repeat, status: '已对齐', changes });
    }
  }
  const original = side(left, blockers, '基线');
  const proposed = right ? side(right, blockers, '候选') : null;
  return {
    repetitions,
    baseline: original,
    ...(right ? { candidate: proposed } : {}),
    pairs,
    blockers,
    outcome: { completed: true, goalMet: right ? blockers.length === 0 : null, adopted: false },
  };
}
