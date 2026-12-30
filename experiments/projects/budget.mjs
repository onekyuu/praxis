import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { fingerprint } from '../evaluators/source/snapshot.mjs';
import { executionVersion } from './decision.mjs';
import { usageSummary } from '../evaluators/source/usage.mjs';

const dimensions = ['tokens', 'uncachedInput', 'toolEvents', 'seconds'];
const natural = (n) => Number.isSafeInteger(n) && n >= 0;
const seconds = (n) => Number.isFinite(n) && n >= 0;
const milliseconds = (value) => Math.round(value * 1000);

function checkAmounts(values) {
  for (const field of dimensions) {
    assert((field === 'seconds' ? seconds : natural)(values?.[field]), field + ' 缺测或无效');
  }
  assert(values.uncachedInput <= values.tokens, '非缓存输入超过总量');
  assert(milliseconds(values.seconds) / 1000 === values.seconds, '累计秒须按原生毫秒精度登记');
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

export function batchBudget(plan, authorization, ledger, active = []) {
  const registration = fingerprint(plan);
  assert(
    authorization?.approved === true &&
      authorization.registration === registration &&
      typeof authorization.evidence === 'string' &&
      authorization.evidence.trim(),
    '没有对应整轮授权',
  );
  if (plan.execution === executionVersion) {
    const { approved, registration: id, evidence } = authorization;
    assert.deepEqual(
      authorization,
      { approved, registration: id, evidence },
      '授权条件须统一绑定到登记',
    );
  }
  assert.equal(ledger.registration, registration, '账本与登记不符');
  return checkBudget(plan, ledger, active);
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
      entry.position === row.position &&
      entry.role === row.role &&
      (entry.ordinal ?? 0) === (row.ordinal ?? 0),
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

// 在途下界只参与本次估算，结算前不进入账本。未发出的领取仍占原预留。
export function balances(plan, ledger, active = []) {
  const { slots, budget } = plan;
  const { humanSeconds } = ledger;
  // 用冻结位置累加小数秒数，保持不同完工顺序下的预算判断一致。
  const entries = [...ledger.entries, ...active].sort(
    (a, b) => (a.position ?? -1) - (b.position ?? -1),
  );
  const { forecast, verification, calibration = 0, setup = 0 } = budget;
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
  const tasks = new Set();
  const seen = new Set();
  for (const row of entries) {
    assert(
      typeof row.role === 'string' && Object.hasOwn(pending, row.role) && pending[row.role] > 0,
      '角色或次数超限',
    );
    if (row.session) {
      assert(!seen.has(row.session), '会话重复计费');
      seen.add(row.session);
    }
    if (row.position != null) {
      const key = [row.position, row.role, row.ordinal ?? 0].join('/');
      assert(!tasks.has(key), '重复预留或结算');
      tasks.add(key);
    }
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
  // 原生调用按毫秒计时，避免相等的秒数在累加后被误判超限。
  if (spent.seconds !== null) spent.seconds = milliseconds(spent.seconds) / 1000;
  reserved.seconds = milliseconds(reserved.seconds) / 1000;
  return { spent, reserved, incomplete };
}

function checkBudget(plan, ledger, active = []) {
  const { slots, budget } = plan;
  const { entries } = ledger;
  const { limits, verification, calibration = 0, setup = 0 } = budget;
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
    assert(row.reused === false, '正式实验只接受本批新会话');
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
  for (const row of active) {
    const slot = slots[row.position];
    assert(slot && row.status === 'running' && !row.usageGap, '在途状态或用量不明');
    if (row.role === 'verification')
      assert(
        subjects.has(row.position) && natural(row.ordinal) && row.ordinal < verification,
        '在途复核未绑定',
      );
    else assert(row.role === slot.direction && row.ordinal === 0, '在途位置与角色不符');
    for (const field of dimensions)
      if (row[field] != null)
        assert((field === 'seconds' ? seconds : natural)(row[field]), '在途用量无效');
  }
  const { spent, reserved } = balances(plan, ledger, active);
  assert(spent.sessions + reserved.sessions <= limits.sessions, '整轮会话超限');
  for (const field of dimensions) {
    assert(spent[field] <= limits[field], field + ' 已超支');
    const projected =
      field === 'seconds'
        ? (milliseconds(spent.seconds) + milliseconds(reserved.seconds)) / 1000
        : spent[field] + reserved[field];
    assert(projected <= limits[field], field + ' 不足以支付余下场次和待结复核');
  }
  const prepared = entries.filter((row) => ['calibration', 'setup'].includes(row.role));
  assert.equal(prepared.length, calibration + setup, '校准或环境准备账单未结');
  return { spent, reserved };
}
