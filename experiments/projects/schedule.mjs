import assert from 'node:assert/strict';
import { fingerprint } from '../evaluators/source/snapshot.mjs';
import { subjects } from './inputs.mjs';
import { directionKey, requiredPositions } from './coverage.mjs';

const groups = {
  tuning: ['stable', 'candidate'],
  baseline: ['disabled', 'stable'],
  candidate: ['stable', 'candidate'],
  release: ['disabled', 'previous', 'current'],
};

export function versionGroups(purpose) {
  assert(typeof purpose === 'string' && Object.hasOwn(groups, purpose), '未知实验用途');
  return [...groups[purpose]];
}

export function schedule(plan) {
  const { purpose, selected = [], controls = [], seed, concurrency = 1 } = plan;
  assert(!Object.hasOwn(plan, 'repeats'), '轮次由实验用途确定，禁止缩减');
  const versions = versionGroups(purpose);
  assert(Number.isSafeInteger(concurrency) && concurrency > 0, '并发上限须为正整数');
  assert(typeof seed === 'string' && /^[a-f\d]{64}$/i.test(seed), '缺少有效的冻结顺序种子');
  assert(Array.isArray(selected) && Array.isArray(controls), '主选与对照须为数组');
  const registered = [...selected, ...controls].map((item) => {
    const subject = subjects.find(
      ({ project, direction }) => item?.project === project && item.direction === direction,
    );
    assert(subject, '未知项目或方向');
    assert.deepEqual(item, subject, '只能按项目与方向登记');
    return subject;
  });
  assert.equal(new Set(registered).size, registered.length, '重复登记项目方向');

  if (purpose === 'tuning') {
    assert(selected.length === 1 && !controls.length, '调优只选一个项目方向');
  } else if (purpose === 'candidate') {
    const targets = new Set(selected.map((subject) => subject.project));
    assert(
      targets.size && controls.some((subject) => !targets.has(subject.project)),
      '候选须分列主选和跨项目对照',
    );
    const basis = plan.decision?.scopeBasis;
    assert(['local', 'global'].includes(basis?.extent), '缺少候选影响范围');
    const { extent, reason } = basis;
    assert.deepEqual(basis, { extent, reason }, '范围字段不符');
    assert(typeof reason === 'string' && reason.trim(), '缺少范围依据');
    if (extent === 'global' || plan.decision.formula?.kind === 'guidance-digest')
      assert.equal(registered.length, subjects.length, '全局主张须覆盖全部方向');
  } else {
    assert(
      !controls.length && (!selected.length || selected.length === subjects.length),
      '要求全量双向登记',
    );
  }

  // 每一轮先排列项目方向，再在同一位置内排列版本。首对已包含在第一轮。
  const scope = registered.length ? registered : subjects;
  // 对照可以保护目标，但不能代替主选。相同方向只读取一次题面。
  const main = purpose === 'candidate' ? selected : scope;
  for (const [key, goals] of Map.groupBy(plan.decision?.formula?.targets ?? [], directionKey)) {
    const subject = main.find((s) => directionKey(s) === key);
    assert(subject, '质量目标未映射到主选 ' + key);
    const expected = requiredPositions(subject);
    for (const goal of goals) {
      const row = expected.find(
        (x) => x.rule === goal.rule && x.responsibility === goal.responsibility,
      );
      assert(row, '质量目标未映射到预设责任 ' + key);
      if (subject.direction === 'review')
        assert.equal(goal.status, row.variant === 'fail' ? 'HIT' : 'CLEAR', '目标与责任类型不符');
    }
  }
  const repeats = purpose === 'tuning' ? [1] : [1, 2, 3];
  const slots = repeats.flatMap((repeat) =>
    shuffle(scope.map((subject) => ({ ...subject, repeat }))).flatMap(({ project, direction }) =>
      shuffle(versions.map((group) => ({ project, direction, group, repeat }))),
    ),
  );
  if (Object.hasOwn(plan, 'slots')) assert.deepEqual(plan.slots, slots, '预登记顺序变化或轮次不全');
  return slots;

  function shuffle(items) {
    return items
      .map((item) => ({ item, rank: fingerprint([seed.toLowerCase(), purpose, item]) }))
      .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0))
      .map(({ item }) => item);
  }
}
