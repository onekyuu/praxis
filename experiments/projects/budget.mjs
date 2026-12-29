import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { fingerprint } from '../evaluators/source/snapshot.mjs';
import { usageSummary } from '../evaluators/source/usage.mjs';

const dimensions = ['tokens', 'uncachedInput', 'toolEvents', 'seconds'];
const natural = (n) => Number.isSafeInteger(n) && n >= 0;
const seconds = (n) => Number.isFinite(n) && n >= 0;

function checkAmounts(values) {
  for (const field of dimensions) {
    assert((field === 'seconds' ? seconds : natural)(values?.[field]), field + ' 缺测或无效');
  }
  assert(values.uncachedInput <= values.tokens, '非缓存输入超过总量');
}

export function nextPosition(plan, authorization, ledger) {
  batchBudget(plan, authorization, ledger);
  let next = 0;
  for (const row of ledger.entries) {
    if (!['generation', 'review'].includes(row.role)) continue;
    assert.equal(row.position, next, '位置重复、缺失或角色错误');
    next++;
  }
  if (plan.purpose === 'baseline' && next >= 2)
    assert(ledger.firstPairChecked === true, '首对原件、成本及隔离尚未核实');
  assert(next < plan.slots.length, '受测位置已用尽');
  return next;
}

export function batchBudget(plan, authorization, ledger) {
  const registration = fingerprint(plan);
  assert(
    authorization?.approved === true &&
      authorization.registration === registration &&
      typeof authorization.evidence === 'string' &&
      authorization.evidence.trim(),
    '没有对应整轮授权',
  );
  assert.equal(ledger.registration, registration, '账本与登记不符');
  return checkBudget(plan, ledger);
}

export function prepareBudget(plan) {
  return checkBudget(plan, { entries: [], humanSeconds: 0 });
}

export function recordCharge({ entries }, row) {
  if (row.status === 'complete') {
    assert(typeof row.session === 'string' && row.session.trim(), '缺少会话标识');
    checkAmounts(row);
  } else assert.equal(row.status, 'interrupted', '未识别的会话状态');
  const index = entries.findIndex(
    (entry) =>
      entry.position === row.position && entry.role === row.role && entry.ordinal === row.ordinal,
  );
  const prior = entries[index];
  if (isDeepStrictEqual(prior, row)) return false;
  if (prior) {
    assert(
      prior.status === 'interrupted' &&
        row.status === 'complete' &&
        prior.session &&
        prior.session === row.session &&
        dimensions.every((field) => prior[field] == null || row[field] >= prior[field]),
      '同一任务的会话或用量冲突',
    );
    entries[index] = row;
  } else {
    assert(!row.session || !entries.some((entry) => entry.session === row.session), '会话重复计费');
    entries.push(row);
  }
  return true;
}

// 已发出但尚无回执的任务仍在未结位置中，不能再按活动进程数多预留一次。
export function balances(plan, ledger) {
  const { slots, budget } = plan;
  const { humanSeconds } = ledger;
  // 用冻结位置累加小数秒数，保持不同完工顺序下的预算判断一致。
  const entries = ledger.entries.toSorted((a, b) => (a.position ?? -1) - (b.position ?? -1));
  const { forecast, verification, calibration, setup } = budget;
  const pending = {
    generation: 0,
    review: 0,
    verification: slots.length * verification,
    calibration,
    setup,
  };
  for (const slot of slots) {
    assert(['generation', 'review'].includes(slot.direction), '受测方向错误');
    pending[slot.direction]++;
  }
  for (const row of entries) {
    assert(
      typeof row.role === 'string' && Object.hasOwn(pending, row.role) && pending[row.role] > 0,
      '角色或次数超限',
    );
    pending[row.role]--;
  }
  const remaining = Object.entries(pending).filter(([, count]) => count);
  for (const [role] of remaining) {
    const cost = forecast[role];
    checkAmounts(cost);
    assert(cost.tokens > 0 && cost.seconds > 0, '不能以零代替整场预留');
  }
  const incomplete = [];
  const partial = entries.filter((row) => row.status !== 'complete');
  if (partial.length) incomplete.push('status');
  const sessions = entries.filter((row) => row.session).length;
  const missing = entries.length - sessions;
  if (missing) incomplete.push('sessions');
  const spent = { sessions: missing && !sessions ? null : sessions, humanSeconds };
  const reserved = { sessions: missing + remaining.reduce((sum, [, count]) => sum + count, 0) };
  for (const field of dimensions) {
    const known = entries.filter((row) => row[field] != null);
    if (known.length < entries.length) incomplete.push(field);
    spent[field] =
      !known.length && entries.length ? null : known.reduce((sum, row) => sum + row[field], 0);
    reserved[field] = remaining.reduce(
      (sum, [role, count]) => sum + forecast[role][field] * count,
      0,
    );
    for (const row of partial) {
      // 单个会话超出预估时，不能挪用其他未结任务的预留。
      reserved[field] += Math.max(0, forecast[row.role][field] - (row[field] ?? 0));
    }
  }
  return { spent, reserved, incomplete };
}

function checkBudget(plan, ledger) {
  const { slots, budget } = plan;
  const { entries } = ledger;
  const { limits, verification, calibration, setup } = budget;
  assert(Array.isArray(entries), '缺少会话账单');
  checkAmounts(limits);
  assert(
    natural(limits.sessions) &&
      seconds(limits.humanSeconds) &&
      seconds(ledger.humanSeconds) &&
      ledger.humanSeconds <= limits.humanSeconds,
    '人工抽查超支或缺测',
  );
  assert(
    natural(verification) && verification > 0 && natural(calibration) && natural(setup),
    '缺少复核或准备预留',
  );
  const sessions = new Set();
  const subjects = new Set();
  const charges = new Set();
  for (const row of entries) {
    assert(row.status === 'complete', '中断、超时或缺答');
    assert(
      typeof row.session === 'string' && row.session.trim() && !sessions.has(row.session),
      '会话缺失或重复费用',
    );
    sessions.add(row.session);
    assert(row.reused === false, '复用须先核对原件和登记');
    if (['generation', 'review'].includes(row.role)) {
      assert(
        natural(row.position) &&
          !subjects.has(row.position) &&
          row.role === slots[row.position]?.direction &&
          (row.ordinal === undefined || row.ordinal === 0),
        '位置重复、缺失或角色错误',
      );
      assert(row.seconds <= plan.settings.timeout, '受测超时');
      subjects.add(row.position);
    } else if (row.role === 'verification') {
      assert(
        subjects.has(row.position) && natural(row.ordinal) && row.ordinal < verification,
        '复核未绑定受测位置',
      );
      if (plan.settings.reviewer) assert(row.seconds <= plan.settings.reviewer.timeout, '复核超时');
      const key = row.position + '-' + row.ordinal;
      assert(!charges.has(key), '复核重复计费');
      charges.add(key);
    }
    checkAmounts(row);
  }
  const totals = entries.length ? usageSummary([{ usage: entries }]) : null;
  assert(!totals?.gaps.length, '原始用量未决');
  const { spent, reserved } = balances(plan, ledger);
  assert(spent.sessions + reserved.sessions <= limits.sessions, '整轮会话超限');
  for (const field of dimensions) {
    assert(spent[field] <= limits[field], field + ' 已超支');
    assert(
      spent[field] + reserved[field] <= limits[field],
      field + ' 不足以支付余下场次和待结复核',
    );
  }
  const prepared = entries.filter((row) => ['calibration', 'setup'].includes(row.role));
  assert.equal(prepared.length, calibration + setup, '校准或环境准备账单未结');
  return { spent, reserved };
}
