import assert from 'node:assert/strict';
import { positionKey, positions } from '../evaluators/source/metrics.mjs';
import { subjects } from './inputs.mjs';

export const executionVersion = 'projects-v2';

export function scoreDecision(result, digest) {
  const required = new Set(result.expected.filter((r) => r.required !== false).map(positionKey));
  const missing = [];
  for (const work of result.process?.work ?? []) {
    if (work.status !== 'PASS') missing.push({ rule: '必要工作', reason: work.reason });
  }
  for (const row of positions(result)) {
    if (!required.has(positionKey(row))) continue;
    if (row.status === 'UNKNOWN')
      missing.push({
        rule: row.rule,
        responsibility: row.responsibility,
        reason: row.reason ?? '必测未决',
      });
  }
  return { digest, missing };
}

export function missingEvidence(scores) {
  for (const [position, score] of Object.entries(scores)) {
    if (score.missing?.length) return { position: Number(position), ...score };
  }
}

// 只消费已核实的同轮比较。未测轮次和诊断信息不能成为提前否决依据。
export function candidateDecision(plan, comparisons, completed, savings) {
  if (plan.purpose !== 'candidate' || !plan.decision) return;
  const { formula } = plan.decision;
  const comparison = comparisons.find((c) => c.before === 'stable' && c.after === 'candidate');
  const pairs = comparison?.pairs ?? [];
  let decline, incomparable, gap;
  for (const pair of pairs) {
    const label = [pair.project, pair.direction, pair.repeat].join('/');
    if (pair.status === '不可比') gap ??= pair.reason;
    if (pair.status !== '已对齐') continue;
    for (const row of pair.changes) {
      const key = [label, row.rule, row.responsibility].join(' ');
      if (row.before?.required === false && row.after?.required === false) continue;
      if (row.status === '退步') {
        const coverageOnly = row.before?.status === 'HIT' && row.after?.status === 'LOCATED';
        decline ??=
          key + (coverageOnly ? ' 引用覆盖退步，根因和核心定位保留 ' : ' 退步 ') + row.reason;
      }
      if (row.status === '不可比') incomparable ??= key + ' 不可比';
      if (row.status === '未决' || row.status === '未测') gap ??= key + ' ' + row.status;
    }
  }
  const targets = formula.targets?.map((target) => {
    const rounds = pairs.filter(
      (p) => p.project === target.project && p.direction === target.direction,
    );
    const improved = [],
      failed = [];
    let known = 0;
    for (const pair of rounds) {
      const row = pair.changes.find(
        (r) => r.rule === target.rule && r.responsibility === target.responsibility,
      );
      if (pair.status !== '已对齐' || !['改善', '保持', '退步'].includes(row?.status)) continue;
      known++;
      if ((row.after.conformance ?? row.after.status) !== target.status) failed.push(pair.repeat);
      else if (row.status === '改善') improved.push(pair.repeat);
    }
    const met = failed.length ? false : known === 3 ? improved.length > 0 : null;
    return { ...target, improved, failed, met };
  });
  const missed = targets?.find((t) => t.met === false);
  let rejection = decline ?? incomparable;
  if (missed)
    rejection ??= [
      missed.rule,
      missed.responsibility,
      missed.failed.length ? '目标未满足' : '三轮无改善',
    ].join(' ');
  if (savings?.numericMet === false) {
    const direction = savings.generation.met === false ? 'generation' : 'review';
    const stats = savings[direction];
    rejection ??=
      direction +
      (stats.positiveLimit < 3
        ? ' 正收益项目最多 ' + stats.positiveLimit + ' 个'
        : ' 降耗数值未达标');
  }
  if (savings?.textReduced === false) rejection ??= '必要侧共同正文未净减少';
  const verified = completed && pairs.length && !gap && !comparison.blockers.length;
  const qualityMet = decline ? false : verified ? true : null;
  const benefit =
    formula.kind === 'quality'
      ? targets.every((t) => t.met)
      : savings?.numericMet && savings.textReduced && savings.workVerified;
  const goalMet = rejection ? false : qualityMet && benefit ? true : null;
  if (qualityMet && savings?.numericMet && savings.textReduced && !savings.workVerified)
    gap = '缺少两侧必要工作证据，请核对正文实收、写前送达及同版复查';
  return { targets, savings, rejection, gap, qualityMet, goalMet };
}

// 资源上限与各组顺序由同一登记的 budget、slots 给出，不能在判据中另填。
export function validateDecision({ decision, purpose, measurement, slots }) {
  assert(decision && typeof decision === 'object', '缺少事前决策登记');
  const { claim, scopeBasis, estimateBasis, mode, formula } = decision;
  assert.deepEqual(decision, { claim, scopeBasis, estimateBasis, mode, formula }, '未知决策字段');
  for (const text of [claim, estimateBasis, ...(purpose === 'candidate' ? [] : [scopeBasis])])
    assert(typeof text === 'string' && text.trim(), '缺少主张、范围或预算估算依据');
  assert(['observe', 'decide'].includes(mode), '未知停止目的');
  assert(mode === 'observe' || purpose === 'candidate', '仅候选验收可提前否决');
  switch (formula?.kind) {
    case 'observation':
      assert.deepEqual(formula, { kind: 'observation' }, '观察不能附带收益阈值');
      assert(mode === 'observe' && purpose !== 'candidate', '候选须登记收益公式');
      break;
    case 'quality': {
      const { targets } = formula;
      assert.deepEqual(formula, { kind: 'quality', targets }, '质量公式字段无效');
      assert(Array.isArray(targets) && targets.length, '缺少质量目标');
      for (const target of targets) {
        const { project, direction, rule, responsibility, status } = target;
        assert.deepEqual(target, { project, direction, rule, responsibility, status });
        assert(
          slots.some((s) => s.project === project && s.direction === direction),
          '目标超出范围',
        );
        assert(
          [rule, responsibility].every((v) => typeof v === 'string' && v.trim()),
          '质量责任无效',
        );
        assert(
          direction === 'review' ? ['HIT', 'CLEAR'].includes(status) : status === 'PASS',
          '目标状态无效',
        );
      }
      break;
    }
    case 'guidance-digest': {
      const { generation, review } = formula;
      assert.deepEqual(
        formula,
        { kind: 'guidance-digest', generation, review },
        '降耗公式字段无效',
      );
      assert(measurement?.kind === formula.kind && purpose === 'candidate', '降耗缺少候选计量');
      assert(
        subjects.every(({ project, direction }) =>
          slots.some((s) => s.project === project && s.direction === direction),
        ),
        '全局降耗须覆盖四项目双方向',
      );
      assert(
        [generation, review].every((v) => Number.isSafeInteger(v) && v > 0),
        '降耗阈值无效',
      );
      break;
    }
    default:
      assert.fail('未知收益公式');
  }
}
