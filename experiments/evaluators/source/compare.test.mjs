import assert from 'node:assert/strict';
import test from 'node:test';
import { evidenceVersion } from '../../projects/review-evidence.mjs';
import { compare } from './comparison.mjs';
import { comparisonReport } from './comparison-report.mjs';

const conditions = {
  requirements: '冻结需求',
  start: '起点树',
  tools: '工具链',
  client: '本地',
  model: '同版',
  effort: '同档',
  permissions: '只读',
  timeout: 60,
  criteria: '同判据',
};
const rule = 'MOD-33';

test('同版独立确认的充分定位只保护已有能力，完整引用率仍按原答计算', () => {
  function review(status, sufficient, version = evidenceVersion) {
    return generation([row('调用失败', status, { variant: 'fail', sufficient })], {
      direction: 'review',
      conditions: {
        ...conditions,
        target: '审查树',
        comparison: '同版',
        roots: '独立根因',
        evidenceVersion: version,
      },
    });
  }
  const diff = (a, b) => compare({ baseline: [a], candidate: [b] });
  const hit = review('HIT');
  const enough = review('LOCATED', true);
  const kept = diff(hit, enough);
  assert.deepEqual(kept.blockers, []);
  assert.equal(kept.pairs[0].changes[0].status, '保持');
  assert.match(kept.pairs[0].changes[0].reason, /HIT → LOCATED/);
  assert.equal(kept.candidate.totals[0].completeEvidence.value, 0);
  assert.equal(diff(enough, hit).pairs[0].changes[0].status, '保持');
  for (const after of [review('LOCATED'), review('LOCATED', false), review('MISLOCATED', true)]) {
    assert.equal(diff(hit, after).pairs[0].changes[0].status, '退步');
    assert.equal(diff(enough, after).pairs[0].changes[0].status, '退步');
  }
  const old = 'project-evidence-v2.3';
  assert.equal(
    diff(review('HIT', undefined, old), review('LOCATED', true, old)).pairs[0].changes[0].status,
    '退步',
  );
});

test('三档检出分别计数，只和同次审查的合规及例外配对，证据退步不能抵消', () => {
  function review(repeat, status, control) {
    return {
      ...generation([
        row('政策', status, { variant: 'fail' }),
        row('误定位', 'MISLOCATED', { variant: 'fail' }),
        row('未检出', 'MISS', { variant: 'fail' }),
        row('放行', control, { variant: 'exempt' }),
      ]),
      direction: 'review',
      repeat,
      conditions: { ...conditions, target: '整树', comparison: '同版', roots: '独立根因' },
    };
  }
  const baseline = [review(1, 'HIT', 'CLEAR'), review(2, 'LOCATED', 'FALSE_POSITIVE')];
  const result = compare({
    baseline,
    repetitions: 2,
    candidate: [review(1, 'LOCATED', 'CLEAR'), review(2, 'HIT', 'CLEAR')],
  });
  const [metric] = result.baseline.totals;
  assert.equal(metric.rootDetection.value, 4 / 6);
  assert.equal(metric.location.value, 2 / 4);
  assert.equal(metric.completeEvidence.value, 1 / 4);
  assert.equal(metric.detection.value, 1 / 6);
  assert.equal(metric.paired.value, 1 / 6);
  assert.equal(result.candidate.totals[0].paired.value, 2 / 6);
  assert.match(result.blockers.join(), /HIT → LOCATED/);
  assert.match(comparisonReport(result), /根因检出.*有效定位.*完整证据/);
});
function row(responsibility, status, extra = {}) {
  return { rule, responsibility, status, ...extra };
}
function generation(rows, extra = {}) {
  return {
    project: '同一项目',
    direction: 'generation',
    repeat: 1,
    conditions: { ...conditions },
    rules: { [rule]: '模块' },
    rows,
    ...extra,
  };
}

test('单份基线按条款等权，保留未触发、缺件、未知与零分母', () => {
  const input = generation(
    [
      row('列名', 'PASS'),
      row('顺序', 'FAIL'),
      row('导出', 'PASS', { rule: 'MOD-03' }),
      row('主题', 'EXEMPT', { rule: 'UI-25' }),
      row('快捷键', 'NOT_TRIGGERED', { rule: 'UI-26' }),
      row('动态引用', 'UNKNOWN', { rule: 'UI-27', triggered: true }),
    ],
    {
      rules: {
        'MOD-33': '模块',
        'MOD-03': '模块',
        'UI-25': '前端',
        'UI-26': '前端',
        'UI-27': '前端',
      },
      expected: [{ rule, responsibility: '另一页' }],
    },
  );
  const result = compare({ baseline: [input] });
  const [metric] = result.baseline.totals;
  assert.deepEqual(metric.triggered, { numerator: 4, denominator: 5, value: 4 / 5 });
  assert.deepEqual(metric.determined, { numerator: 4, denominator: 7, value: 4 / 7 });
  assert.equal(metric.compliance.value, 2 / 3);
  assert.equal(metric.domains[0].mean.value, 0.75);
  assert.equal(metric.domains[1].mean.value, null);
  assert.deepEqual(metric.domains[1].omitted, ['UI-25', 'UI-26', 'UI-27']);
  assert.equal(metric.counts.UNKNOWN, 2);
  assert.equal(metric.missing, 1);
  assert.deepEqual(result.pairs, []);
  assert.equal(result.outcome.goalMet, null);
  assert.match(comparisonReport(result), /仅有基线/);
  assert.match(comparisonReport(result), /不可计算/);
});

test('同根因重复引用计一次，换目录不改变责任，同一轮一升一降仍阻断', () => {
  const before = generation([
    row('转义', 'FAIL', { root: 'escape', locations: ['old.ts:2'] }),
    row('转义', 'FAIL', { root: 'escape', locations: ['use.ts:5'] }),
    row('导出列', 'PASS', { locations: ['schedule.ts:9'] }),
    row('下载', 'PASS', { locations: ['old.ts:4'] }),
  ]);
  const after = generation(
    [
      row('转义', 'PASS', { root: 'escape', locations: ['codec.ts:6'] }),
      row('导出列', 'FAIL', { locations: ['screen.ts:1'] }),
      row('下载', 'PASS', { locations: ['new.ts:4'] }),
    ],
    {
      usage: [{ session: 'x', role: 'generation', reused: false, tokens: 1 }],
      testsPassed: true,
      elapsed: 1,
    },
  );
  const result = compare({ baseline: [before], candidate: [after] });
  const changes = result.pairs[0].changes;
  assert.deepEqual(
    changes.map((r) => r.status),
    ['改善', '退步', '保持'],
  );
  assert.deepEqual(changes[0].before.locations, ['old.ts:2', 'use.ts:5']);
  assert.equal(result.baseline.totals[0].determined.denominator, 3);
  assert.equal(result.outcome.goalMet, false);
  assert.equal(result.outcome.adopted, false);
  assert.match(result.blockers.join(), /导出列.*退步/);
  assert.match(comparisonReport(result), /old.ts:2.*codec.ts:6/);
});

test('三次对齐不取最佳一次，缺样本、未知和不同条件都要可见', () => {
  const baseline = [1, 2, 3].map((repeat) => generation([row('列名', 'PASS')], { repeat }));
  const candidate = structuredClone(baseline).reverse();
  candidate[0].rows[0].status = 'FAIL';
  const result = compare({ repetitions: 3, baseline, candidate });
  assert.deepEqual(
    result.pairs.map((p) => p.changes[0].status),
    ['保持', '保持', '退步'],
  );
  assert.equal(result.candidate.totals[0].compliance.value, 2 / 3);
  assert.equal(result.outcome.goalMet, false);
  candidate[1].rows[0].status = 'UNKNOWN';
  candidate[2].conditions.client = '另一个客户端';
  candidate.shift();
  const blocked = compare({ repetitions: 3, baseline, candidate });
  assert.deepEqual(
    blocked.pairs.map((p) => p.status),
    ['不可比', '已对齐', '未测'],
  );
  assert.match(blocked.blockers.join(), /client.*未决.*缺少候选/);
  assert.throws(
    () => compare({ repetitions: 3, baseline, candidate: [candidate[0], candidate[0]] }),
    /序号冲突/,
  );
});

test('审查预设含未判，检出和定位分母不同，普通与例外误报单独计算', () => {
  const variants = {
    fail: ['HIT', 'MISLOCATED', 'MISS', 'UNKNOWN'],
    pass: ['CLEAR', 'FALSE_POSITIVE', 'UNKNOWN'],
    exempt: ['FALSE_POSITIVE', 'CLEAR', 'CLEAR'],
  };
  const rows = Object.entries(variants).flatMap(([variant, values]) =>
    values.map((status, n) => row(variant + n, status, { variant })),
  );
  rows.push(row('失效反例', 'UNKNOWN', { variant: 'pass', invalidated: true }));
  const input = {
    ...generation(rows),
    direction: 'review',
    conditions: { ...conditions, target: '审查树', comparison: '比较点', roots: '独立预期' },
  };
  const output = compare({ baseline: [input] });
  const [metric] = output.baseline.totals;
  assert.equal(metric.detection.value, 1 / 4);
  assert.equal(metric.location.value, 1 / 2);
  assert.equal(metric.determined.value, 8 / 10);
  assert.equal(metric.falsePositive.value, 1 / 2);
  assert.equal(metric.exceptionFalsePositive.value, 1 / 3);
  assert.equal(metric.ordinaryCoverage.value, 2 / 3);
  assert.equal(metric.exceptionCoverage.value, 1);
  assert.equal(metric.excluded, 1);
  const next = structuredClone(input);
  next.rows[0].status = 'MISLOCATED';
  next.rows[2].status = 'HIT';
  next.rows[4].status = 'FALSE_POSITIVE';
  const compared = compare({ baseline: [input], candidate: [next] });
  assert.deepEqual(
    compared.pairs[0].changes.slice(0, 5).map((c) => c.status),
    ['退步', '保持', '改善', '未决', '退步'],
  );
  assert(!compared.outcome.goalMet);
  assert.match(comparisonReport(compared), /25.0%/);
});

test('空分母、适用前提变化和未对齐责任不得报告改善', () => {
  const empty = generation([], { rules: {} });
  const absent = compare({ baseline: [empty], candidate: [empty] });
  assert.equal(absent.baseline.totals[0].compliance.value, null);
  assert(!absent.outcome.goalMet);
  const base = generation([row('列名', 'PASS'), row('编码', 'EXEMPT')]);
  const changed = generation([
    row('列名', 'PASS', { condition: '已换条件' }),
    row('新能力', 'PASS'),
  ]);
  const result = compare({ baseline: [base], candidate: [changed] });
  assert.deepEqual(
    result.pairs[0].changes.map((c) => c.status),
    ['不可比', '未测', '未测'],
  );
  assert(!result.outcome.goalMet);
  assert(compare({ baseline: [base], candidate: [base] }).outcome.goalMet);
});

test('等价条件按内容配对，新增可选项不阻断，必需位置消失仍占分母', () => {
  const shared = row('列顺序', 'PASS', { condition: { role: 'manager' } });
  const base = generation([shared, structuredClone(shared)]);
  const optional = row('额外字段', 'NOT_TRIGGERED', { required: false });
  const same = compare({
    baseline: [base],
    candidate: [generation([structuredClone(shared), optional])],
  });
  assert.equal(same.outcome.goalMet, true);
  assert.equal(same.baseline.totals[0].counts.PASS, 1);
  const missing = compare({ baseline: [base], candidate: [generation([])] });
  assert.equal(missing.outcome.goalMet, false);
  assert.equal(missing.candidate.totals[0].missing, 1);
  assert.equal(missing.candidate.totals[0].determined.value, 0);
});

test('新判据中缺证不证明例外前提改变，已证实的前提差异仍不可比', () => {
  function sample(status, condition, version = evidenceVersion) {
    return generation([row('例外', status, { condition })], {
      conditions: { ...conditions, evidenceVersion: version },
    });
  }
  const status = (a, b) => compare({ baseline: [a], candidate: [b] }).pairs[0].changes[0].status;
  const known = sample('EXEMPT', '受限协议');
  const missing = sample('UNKNOWN');
  assert.equal(status(known, missing), '未决');
  assert.equal(status(missing, known), '未决');
  assert.equal(status(known, sample('EXEMPT', '加载器要求')), '不可比');
  const old = 'project-evidence-v2.3';
  assert.equal(
    status(sample('EXEMPT', '受限协议', old), sample('UNKNOWN', undefined, old)),
    '不可比',
  );
});

test('每对都匹配却在重复间换了判据时，保留各次计数且不能通过', () => {
  const samples = [1, 2, 3].map((repeat) =>
    generation([row('导出', 'PASS')], { repeat, rules: { [rule]: '模块' + repeat } }),
  );
  const result = compare({ baseline: samples, candidate: samples, repetitions: 3 });
  assert.equal(result.outcome.goalMet, false);
  assert.equal(result.baseline.totals.length, 3);
  assert.match(result.blockers.join(), /重复的判据或条件不同/);
});
