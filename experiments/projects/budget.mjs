import assert from 'node:assert/strict';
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

// 保留每项实际用量。账单缺字段时不估成零，也不能用重复的会话抵消待结复核。
export function nextPosition(plan, authorization, ledger) {
  const registration = fingerprint(plan);
  assert(
    authorization?.approved === true &&
      authorization.registration === registration &&
      authorization.evidence?.trim(),
    '没有对应整轮授权',
  );
  assert.equal(ledger.registration, registration, '账本与登记不符');
  const { slots, budget } = plan;
  const { entries } = ledger;
  const { limits, forecast, verification, calibration, setup } = budget;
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
  const pending = {
    generation: 0,
    review: 0,
    verification: slots.length * verification,
    calibration,
    setup,
  };
  for (const slot of slots) pending[slot.direction]++;
  const sessions = new Set();
  const charges = new Set();
  let next = 0;
  for (const row of entries) {
    assert(row.status === 'complete', '中断、超时或缺答');
    assert(
      typeof row.session === 'string' && row.session.trim() && !sessions.has(row.session),
      '会话缺失或重复费用',
    );
    sessions.add(row.session);
    assert(row.reused === false, '复用须先核对原件和登记');
    assert(Object.hasOwn(pending, row.role) && pending[row.role] > 0, '角色或次数超限');
    if (['generation', 'review'].includes(row.role)) {
      assert(
        row.position === next && row.role === slots[next]?.direction,
        '位置重复、缺失或角色错误',
      );
      assert(row.seconds <= plan.settings.timeout, '受测超时');
      next++;
    } else if (row.role === 'verification') {
      assert(
        natural(row.position) &&
          row.position < next &&
          natural(row.ordinal) &&
          row.ordinal < verification,
        '复核未绑定受测位置',
      );
      const key = row.position + '-' + row.ordinal;
      assert(!charges.has(key), '复核重复计费');
      charges.add(key);
    }
    checkAmounts(row);
    pending[row.role]--;
  }
  const totals = entries.length ? usageSummary([{ usage: entries }]) : null;
  assert(!totals?.gaps.length, '原始用量未决');
  const remaining = Object.entries(pending).filter(([, count]) => count);
  for (const [role] of remaining) {
    const cost = forecast[role];
    checkAmounts(cost);
    assert(cost.tokens > 0 && cost.seconds > 0, '不能以零代替整场预留');
  }
  assert(
    sessions.size + remaining.reduce((sum, [, count]) => sum + count, 0) <= limits.sessions,
    '整轮会话超限',
  );
  for (const field of dimensions) {
    const spent = Object.values(totals?.byRole ?? {}).reduce(
      (sum, role) => sum + role.fresh[field],
      0,
    );
    const reserved = remaining.reduce(
      (sum, [role, count]) => sum + forecast[role][field] * count,
      0,
    );
    assert(spent <= limits[field], field + ' 已超支');
    assert(spent + reserved <= limits[field], field + ' 不足以支付余下场次和待结复核');
  }
  assert(!pending.calibration && !pending.setup, '校准或环境准备账单未结');
  if (plan.purpose === 'baseline' && next >= 2)
    assert(ledger.firstPairChecked === true, '首对原件、成本及隔离尚未核实');
  assert(next < slots.length, '受测位置已用尽');
  return next;
}
