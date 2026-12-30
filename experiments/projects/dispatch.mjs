import assert from 'node:assert/strict';
import { missingEvidence } from './decision.mjs';
import { versionGroups } from './schedule.mjs';

export function firstGroupSize({ purpose }) {
  return versionGroups(purpose).length;
}

// 评分写出到快照发布之间，已结账本也能表明下一次调用必须等待。
export function pendingScores(plan, { ledger, scores }) {
  const ready = [];
  const complete = ledger.entries.filter((row) => row.status === 'complete');
  for (const [position, rows] of Map.groupBy(complete, (row) => row.position)) {
    if (!Object.hasOwn(scores, position) && rows.length === 1 + plan.budget.verification)
      ready.push(position);
  }
  return ready;
}

// 调度前由 batchBudget 核验会话、位置与复核序号。尚未结算的领取仍独占项目。
export function nextTask(plan, { active, ledger, scores, phase, stop }) {
  if (stop || (phase && phase !== 'running') || missingEvidence(scores)) return null;
  const { slots, concurrency = 1 } = plan;
  if (active.length >= concurrency || ledger.entries.some((row) => row.status !== 'complete'))
    return null;

  const first = firstGroupSize(plan);
  const released =
    ledger.firstPairChecked === true &&
    slots.slice(0, first).every((_, i) => Object.hasOwn(scores, i));
  const charges = Map.groupBy(ledger.entries, (row) => row.position);
  const busy = new Set(active.map(({ position }) => slots[position].project));
  let round;
  for (const [position, slot] of slots.entries()) {
    if (!released && position >= first) break;
    const settled = charges.get(position) ?? [];
    if (Object.hasOwn(scores, position)) {
      assert.equal(settled.length, 1 + plan.budget.verification, '评分位置缺少已结会话');
      continue;
    }
    round ??= slot.repeat;
    if (slot.repeat !== round) break;
    if (busy.has(slot.project)) continue;
    busy.add(slot.project);
    if (!settled.length) return { position, role: slot.direction, ordinal: 0 };
    for (let ordinal = 0; ordinal < plan.budget.verification; ordinal++) {
      if (!settled.some((row) => row.role === 'verification' && row.ordinal === ordinal))
        return { position, role: 'verification', ordinal };
    }
    // 所有盲核已结。该项目要等评分完成才能派发下一个版本。
  }
  return null;
}
