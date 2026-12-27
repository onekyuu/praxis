import assert from 'node:assert/strict';

// 是否满足契约与放行依据分别记载。保留原五态统计分母，不把例外当普通通过。
export function judgmentStatus({ rule, conformance, basis }) {
  if (conformance !== 'PASS') {
    assert(
      ['FAIL', 'UNKNOWN', 'NOT_TRIGGERED'].includes(conformance) && basis === 'NONE',
      '违反、未触发和缺证不能带放行依据',
    );
    return conformance;
  }
  // MOD-23 的适用前提是固定时点，包括按签发版本重建的历史记录。
  if (rule === 'MOD-23') return basis === 'SNAPSHOT' ? 'EXEMPT' : 'UNKNOWN';
  if (basis === 'DIRECT') return 'PASS';
  assert(basis === 'EXCEPTION', '例外依据与条款不符');
  return 'EXEMPT';
}
