import assert from 'node:assert/strict';
import test from 'node:test';
import { subjects } from './inputs.mjs';
import { schedule, versionGroups } from './schedule.mjs';
import { requiredPositions } from './coverage.mjs';
import { candidateDecision, validateDecision } from './decision.mjs';

const seed = '2c'.repeat(32);
const target = { project: 'commerce-web', direction: 'generation' };
const control = { project: 'business-api', direction: 'review' };

test('仅候选同轮比较支持收益，每项目标必须各轮达标且有改善', () => {
  const goal = { ...control, rule: 'PY-20', responsibility: '退款结算', status: 'HIT' };
  const formula = { kind: 'quality', targets: [goal] };
  const plan = { purpose: 'candidate', decision: { formula } };
  const pairs = [1, 2, 3].map((repeat) => ({
    ...control,
    repeat,
    status: '已对齐',
    changes: [
      {
        rule: goal.rule,
        responsibility: goal.responsibility,
        status: repeat === 1 ? '改善' : '保持',
        before: { status: repeat === 1 ? 'MISS' : 'HIT' },
        after: { status: 'HIT' },
      },
    ],
  }));
  const comparison = { before: 'stable', after: 'candidate', pairs, blockers: [] };
  const assess = (complete = true) => candidateDecision(plan, [comparison], complete);
  assert.equal(assess().goalMet, true);
  assert.equal(assess(false).goalMet, null);
  const first = pairs[0];
  pairs[0] = { ...first, status: '不可比', reason: 'start 不同', changes: [] };
  assert.equal(assess().qualityMet, null);
  assert.equal(assess().goalMet, null);
  assert.equal(assess(false).rejection, undefined);
  assert.match(assess().gap, /start 不同/);
  pairs[0] = first;
  const original = first.changes[0];
  first.changes[0] = { ...original, status: '不可比', reason: '适用条件发生变化' };
  assert.match(assess(false).rejection, /PY-20.*不可比/);
  first.changes[0] = original;
  const also = { ...goal, rule: 'FN-13', responsibility: '备盘' };
  formula.targets.push(also);
  assert.equal(assess().goalMet, null);
  for (const pair of pairs)
    pair.changes.push({
      ...also,
      status: '保持',
      before: { status: 'HIT' },
      after: { status: 'HIT' },
    });
  assert.equal(assess().goalMet, false);
  formula.targets.pop();
  for (const pair of pairs) pair.changes.pop();
  for (const purpose of ['release', 'baseline', 'tuning'])
    assert.equal(candidateDecision({ ...plan, purpose }, [comparison], true), undefined);
  const row = pairs[0].changes[0];
  row.status = '保持';
  row.before.status = 'HIT';
  assert.equal(assess().goalMet, false);
  row.after.status = 'MISS';
  row.before.status = 'MISS';
  assert.equal(assess().goalMet, false);
  row.status = '未决';
  row.after.status = 'UNKNOWN';
  assert.equal(assess().goalMet, null);
  assert.equal(assess(false).rejection, undefined);
  pairs[1].changes.push({
    rule: 'FN-13',
    responsibility: '备盘',
    status: '退步',
    reason: 'HIT → MISS',
  });
  assert.match(assess(false).rejection, /FN-13/);
  assert.equal(assess(false).goalMet, false);
  pairs[1].changes[1] = {
    ...also,
    status: '退步',
    reason: 'HIT → LOCATED',
    before: { status: 'HIT' },
    after: { status: 'LOCATED' },
  };
  assert.match(assess(false).rejection, /引用覆盖退步，根因和核心定位保留/);
  assert.equal(assess(false).qualityMet, false);
});

test('降耗的数值与替换差都通过也不能代替同等工作，正式三版不能借用前一对的改善', () => {
  const plan = { purpose: 'candidate', decision: { formula: { kind: 'guidance-digest' } } };
  const pair = { ...control, repeat: 1, status: '已对齐', changes: [] };
  const compared = { before: 'stable', after: 'candidate', pairs: [pair], blockers: [] };
  const savings = { numericMet: true, textReduced: true };
  const result = candidateDecision(plan, [compared], true, savings);
  assert.deepEqual(result.savings, savings);
  assert.match(result.gap, /写前送达.*同版复查/);
  assert.equal(result.qualityMet, true);
  assert.equal(result.goalMet, null);
  const verified = { ...savings, workVerified: true };
  assert.equal(candidateDecision(plan, [compared], true, verified).goalMet, true);
  assert.equal(candidateDecision(plan, [compared], false, verified).goalMet, null);
  assert.equal(
    candidateDecision(plan, [compared], true, { ...verified, textReduced: null }).goalMet,
    null,
  );
  assert.equal(candidateDecision(plan, [compared], false, savings).gap, undefined);
  assert.equal(
    candidateDecision(plan, [compared], false, { ...savings, textReduced: false }).goalMet,
    false,
  );
  const release = [
    { before: 'disabled', after: 'previous', pairs: [{ ...pair, changes: [{ status: '改善' }] }] },
    { before: 'previous', after: 'current', pairs: [{ ...pair, changes: [{ status: '保持' }] }] },
  ];
  assert.equal(candidateDecision({ ...plan, purpose: 'release' }, release, true), undefined);
});

function candidatePlan(selected = [target], controls = [control]) {
  const reason = '核对件数校验和跨项目重放，其他方向不加载改动且契约与目标独立';
  return {
    purpose: 'candidate',
    seed,
    selected,
    controls,
    decision: { scopeBasis: { extent: 'local', reason } },
  };
}

test('调优一对，候选仅对已登记的主选及跨域对照各跑三对', () => {
  const selected = [target];
  const tuning = schedule({ purpose: 'tuning', selected, seed });
  assert.equal(tuning.length, 2);
  assert.deepEqual(new Set(tuning.map((row) => row.group)), new Set(['stable', 'candidate']));
  for (const { group, ...position } of tuning) assert.deepEqual(position, { ...target, repeat: 1 });

  const candidate = schedule(candidatePlan());
  assert.equal(candidate.length, 12);
  for (const subject of [target, control]) {
    for (const group of ['stable', 'candidate']) {
      assert.deepEqual(
        candidate
          .filter(
            (row) =>
              row.project === subject.project &&
              row.direction === subject.direction &&
              row.group === group,
          )
          .map((row) => row.repeat),
        [1, 2, 3],
      );
    }
  }
  const plan = candidatePlan(
    subjects.filter((row) => row.project !== control.project),
    subjects.filter((row) => row.project === control.project),
  );
  plan.decision.scopeBasis.extent = 'global';
  const full = schedule(plan);
  assert.equal(full.length, 48);
});

test('多个主选共用一次范围说明和跨项目对照，不接受空依据、少轮或全局缺项', () => {
  const plan = candidatePlan([target, { ...target, direction: 'review' }]);
  const slots = schedule(plan);
  assert.equal(slots.length, 18);
  assert.throws(() => schedule({ ...plan, slots: slots.slice(0, -2) }), /轮次/);
  assert.throws(() => schedule({ ...plan, repeats: 1 }), /轮次/);
  assert.throws(() => schedule({ ...plan, decision: { scopeBasis: '仅历史失败' } }), /影响范围/);
  const basis = plan.decision.scopeBasis;
  assert.throws(
    () => schedule({ ...plan, decision: { scopeBasis: { ...basis, reason: ' ' } } }),
    /依据/,
  );
  assert.throws(
    () => schedule({ ...plan, decision: { scopeBasis: { ...basis, extent: 'global' } } }),
    /全局/,
  );
  assert.throws(
    () =>
      schedule({ ...plan, decision: { ...plan.decision, formula: { kind: 'guidance-digest' } } }),
    /全局/,
  );
});

test('质量目标只需填写一次，责任须属于主选且与对照类型相符', () => {
  const plan = candidatePlan([control], [target]);
  const goal = { ...control, rule: '', responsibility: '', status: 'HIT' };
  plan.decision.formula = { kind: 'quality', targets: [goal] };
  for (const { rule, responsibility, variant } of requiredPositions(control)) {
    Object.assign(goal, { rule, responsibility, status: variant === 'fail' ? 'HIT' : 'CLEAR' });
    assert.equal(schedule(plan).length, 12);
    goal.status = goal.status === 'HIT' ? 'CLEAR' : 'HIT';
    assert.throws(() => schedule(plan), /目标与责任类型/);
  }
  goal.responsibility = '未登记的消费者';
  assert.throws(() => schedule(plan), /未映射/);
  Object.assign(goal, target, requiredPositions(target)[0], { status: 'PASS' });
  assert.throws(() => schedule(plan), /未映射/);
});

test('四种用途只接受可测责任，不能把目录中的库存缓存当成必测改善', () => {
  const { rule, responsibility } = requiredPositions(target)[0];
  for (const purpose of ['candidate', 'tuning', 'baseline', 'release']) {
    const plan =
      purpose === 'candidate'
        ? candidatePlan()
        : { purpose, seed, selected: purpose === 'tuning' ? [target] : [], decision: {} };
    const goal = { ...target, rule, responsibility, status: 'PASS' };
    plan.decision.formula = { kind: 'quality', targets: [goal] };
    assert.doesNotThrow(() => schedule(plan));
    Object.assign(goal, { rule: 'MOD-21', responsibility: '库存查询缓存失效' });
    assert.throws(() => schedule(plan), /未映射/, purpose);
  }
});

test('生成目标登记契约符合，历史快照的统计标签不能当作目标', () => {
  const plan = candidatePlan();
  const goal = {
    ...target,
    rule: 'MOD-23',
    responsibility: '自提单与当前价格和取件人的边界',
    status: 'PASS',
  };
  Object.assign(plan.decision, {
    claim: '保留签发价格',
    estimateBasis: '模拟',
    mode: 'observe',
    formula: { kind: 'quality', targets: [goal] },
  });
  plan.slots = schedule(plan);
  validateDecision(plan);
  goal.status = 'EXEMPT';
  assert.throws(() => validateDecision(plan), /目标状态无效/);
});

test('全量基线 48 个位置，正式三组 72 个，首对计入且每轮每组不重不漏', () => {
  for (const [purpose, count, versions] of [
    ['baseline', 48, ['disabled', 'stable']],
    ['release', 72, ['disabled', 'previous', 'current']],
  ]) {
    const rows = schedule({ purpose, seed });
    assert.deepEqual(versionGroups(purpose), versions);
    assert.deepEqual(rows, schedule({ purpose, seed, concurrency: 2 }));
    assert.equal(rows.length, count);
    assert.deepEqual(rows, schedule({ purpose, seed, selected: subjects.toReversed() }));
    assert.notDeepEqual(rows, schedule({ purpose, seed: 'a1'.repeat(32) }));
    const firstGroups = new Set();
    const blocks = new Set();
    for (let i = 0; i < count; i += versions.length) {
      const block = rows.slice(i, i + versions.length);
      const { project, direction, repeat } = block[0];
      firstGroups.add(block[0].group);
      blocks.add(JSON.stringify([project, direction, repeat]));
      assert.deepEqual(new Set(block.map((row) => row.group)), new Set(versions));
      for (const { group, ...position } of block) {
        assert.deepEqual(position, { project, direction, repeat });
      }
    }
    assert.equal(rows[0].repeat, 1);
    assert.equal(blocks.size, 24);
    assert.deepEqual(firstGroups, new Set(versions));
  }
});

test('拒绝错版方向、非法用途、缺少种子、单域候选、重复或越界的登记', () => {
  const selected = [target];
  const controls = [control];
  for (const invalid of [
    { purpose: 'toString' },
    { purpose: 'baseline', seed: null },
    { purpose: 'baseline', seed: 'x'.repeat(64) },
    { purpose: 'baseline', concurrency: 0 },
    { purpose: 'baseline', concurrency: 1.5 },
    { purpose: 'baseline', concurrency: '2' },
    { purpose: 'baseline', concurrency: null },
    { purpose: 'release', selected },
    { purpose: 'baseline', controls },
    { purpose: 'tuning', selected: [...selected, control] },
    { purpose: 'tuning', selected, controls },
    { purpose: 'tuning', selected: [{ ...target, group: 'stable' }] },
    { purpose: 'tuning', selected: [{ ...target, project: 'unknown' }] },
    { purpose: 'tuning', selected: [{ ...target, direction: 'generate' }] },
    { purpose: 'candidate', selected },
    { purpose: 'candidate', controls },
    { purpose: 'candidate', selected, controls: [{ ...target, direction: 'review' }] },
    { purpose: 'candidate', selected, controls: [control, { ...target }] },
    { purpose: 'candidate', selected: [target, { ...target }], controls },
  ]) {
    assert.throws(() => schedule({ seed, ...invalid }), assert.AssertionError);
  }
});
