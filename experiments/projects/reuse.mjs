import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { readBatch, readSeal } from '../evaluators/source/batch.mjs';
import { fingerprint, inside } from '../evaluators/source/snapshot.mjs';
import { batchBudget } from './budget.mjs';
import { checkpoint, closed } from './checkpoint.mjs';
import { executionVersion, validateDecision } from './decision.mjs';
import { batchReport } from './report.mjs';
import { checkMeasurement } from './readings.mjs';
import { loadCalibration, readCalibration, scoringCriteria } from './calibration.mjs';
import { schedule } from './schedule.mjs';
import { directionKey } from './coverage.mjs';

export function validateReuse({ reuse, batch }) {
  if (reuse === undefined) return;
  const { allowReference, newSamplesOnly, source } = reuse;
  assert(
    typeof allowReference === 'boolean' && typeof newSamplesOnly === 'boolean',
    '须明确复用权限',
  );
  assert.deepEqual(
    reuse,
    { allowReference, newSamplesOnly, ...(source && { source }) },
    '未知复用字段',
  );
  if (!source) return;
  assert(!newSamplesOnly, '限定新样本时不能引用旧比较');
  assert.deepEqual(
    source,
    { batch: source.batch, registration: source.registration },
    '只能引用完整登记',
  );
  assert(
    /^projects\/\d{4}-\d{2}-\d{2}-\d{3}$/.test(source.batch) && source.batch !== batch,
    '引用批次无效',
  );
  assert(/^[a-f0-9]{64}$/.test(source.registration), '缺少原登记指纹');
}

// 只比较事前条件。封存、会话归属及整组完整性仍须从原批次核实。
export function reuseConflicts(plan, original, preview = false) {
  const conflicts = [];
  if (plan.reuse?.newSamplesOnly !== false) conflicts.push('本批只用新样本');
  if (original.reuse?.allowReference !== true) conflicts.push('原批未允许引用');
  if (
    plan.reuse?.source?.registration !== fingerprint(original) ||
    plan.reuse?.source?.batch !== original.batch
  )
    conflicts.push('来源登记不符');
  if (original.execution !== executionVersion) conflicts.push('旧版仅供原口径回查');
  if (!original.coverage?.length) conflicts.push('原批缺少冻结责任清单');
  if (plan.purpose !== original.purpose) conflicts.push('purpose');
  if (preview) return conflicts;
  for (const key of ['selected', 'controls']) {
    const keys = (p) => new Set((p[key] ?? []).map(directionKey));
    if (!isDeepStrictEqual(keys(plan), keys(original))) conflicts.push(key);
  }
  for (const key of ['slots', 'concurrency', 'coverage']) {
    if (!isDeepStrictEqual(plan[key], original[key])) conflicts.push(key);
  }
  // 只有计量副本可迁移。checkMeasurement 按登记摘要重扫新目录，加载客户端仍须相同。
  let products = plan.products;
  if (
    plan.measurement?.kind === 'guidance-digest' &&
    original.measurement?.kind === 'guidance-digest'
  ) {
    products = { ...products };
    for (const group of ['stable', 'candidate'])
      products[group] = { ...products[group], source: original.products[group].source };
  }
  if (!isDeepStrictEqual(products, original.products)) conflicts.push('products');
  for (const key of ['claim', 'mode', 'formula']) {
    if (!isDeepStrictEqual(plan.decision?.[key], original.decision?.[key]))
      conflicts.push('decision.' + key);
  }
  if (plan.decision?.scopeBasis?.extent !== original.decision?.scopeBasis?.extent)
    conflicts.push('decision.scopeBasis');
  if (plan.measurement?.kind !== original.measurement?.kind) conflicts.push('measurement');
  if (plan.budget.verification !== original.budget.verification) conflicts.push('复核次数');
  for (const key of new Set([...Object.keys(original.settings), ...Object.keys(plan.settings)])) {
    if (!isDeepStrictEqual(plan.settings[key], original.settings[key]))
      conflicts.push('settings.' + key);
  }
  return conflicts;
}

// 永远不把核对结果交给排程或预算扣减，同一原件不增加独立重复次数。
export async function referenceReport(targetDir, batch) {
  // 只含计划时可以查原件。已有封存则必须核验，不能在封存损坏时回退。
  const preview = isDeepStrictEqual(fs.readdirSync(targetDir), ['plan.json']);
  const target = preview
    ? JSON.parse(fs.readFileSync(inside(targetDir, 'plan.json'), 'utf8'))
    : readSeal(targetDir, 'registration');
  if (!preview)
    assert(
      target.batch === batch && target.execution === executionVersion,
      '旧格式或异批登记不能引用',
    );
  validateReuse({ reuse: target.reuse, batch });
  const source = target.reuse?.source;
  assert(source, '未登记可引用的完整比较');
  const dir = readBatch(source.batch);
  const original = readSeal(dir, 'registration');
  const conflicts = reuseConflicts(target, original, preview);
  if (conflicts.length) return { eligible: false, conflicts };
  const plan = preview ? original : target;
  validateDecision(plan);
  schedule(plan);
  const state = checkpoint(dir, original);
  assert(
    state?.phase === 'complete' && !state.stop && !closed(dir) && !state.active.length,
    '原批中断、未完成或已停派',
  );
  const authorization = readSeal(dir, 'authorization');
  assert.equal(state.authorization, fingerprint(authorization), '原授权绑定不符');
  batchBudget(original, authorization, state.ledger);
  // 交接目录和词表可移动。用原判据锁定内容与来源，不改写原登记。
  const calibration = readCalibration(plan.handoff);
  assert.equal(scoringCriteria(calibration), original.settings.criteria, '校准材料与原判据不符');
  loadCalibration(calibration);
  if (plan.measurement) checkMeasurement(plan);
  const report = await batchReport(dir, original, state, plan);
  assert(report.outcome.completed, '原对照或复核凭证不全');
  // 引用的是完整比较，不能按比较结果筛掉有退步的批次。
  const aligned = report.comparisons.every(
    (c) =>
      c.pairs.length &&
      c.pairs.every(
        (pair) =>
          pair.status === '已对齐' &&
          pair.changes.every((row) => ['退步', '保持', '改善'].includes(row.status)),
      ),
  );
  const measured = !plan.measurement || report.contrasts.every((c) => c.guidance?.shared.length);
  return {
    eligible: preview ? null : aligned && measured,
    source,
    additionalSessions: 0,
    originalUsage: report.usage,
    contrasts: report.contrasts,
    originalOutcome: report.outcome,
    originalDecision: report.decision,
    positions: report.positions,
    coverage: report.coverage,
    comparisons: report.comparisons,
    blockers: report.blockers,
  };
}
