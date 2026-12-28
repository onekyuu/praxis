import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { rubric } from './snapshot.mjs';

const reviewStates = {
  fail: ['MISS', 'MISLOCATED', 'LOCATED', 'HIT', 'UNKNOWN'],
  pass: ['CLEAR', 'FALSE_POSITIVE', 'UNKNOWN'],
  exempt: ['CLEAR', 'FALSE_POSITIVE', 'UNKNOWN'],
};

export const positionKey = (row) => JSON.stringify([row.rule, row.root ?? row.responsibility]);

// 物理位置只作证据。同一根因的多个引用不增加分母，互相矛盾的判定保留未决。
export function positions({ direction, rules, rows, expected = [] }) {
  const registry = new Map();
  for (const row of [...rows, ...expected]) {
    assert(
      Object.hasOwn(rules, row.rule) &&
        typeof row.responsibility === 'string' &&
        row.responsibility.trim(),
      '位置缺少已登记条款或业务责任',
    );
    if (row.root != null) assert(typeof row.root === 'string' && row.root.trim(), '无效根因');
    if (direction === 'review') assert(Object.hasOwn(reviewStates, row.variant), '未登记审查类型');
  }
  for (const [key, refs] of Map.groupBy(rows, positionKey)) {
    const first = refs[0];
    for (const row of refs) {
      const allowed =
        direction === 'generation' ? Object.keys(rubric.states) : reviewStates[row.variant];
      assert(allowed.includes(row.status), '不支持的判定 ' + row.status);
      assert(row.variant === first.variant, '同一根因的对照类型冲突');
    }
    const result = { ...first, locations: [...new Set(refs.flatMap((r) => r.locations ?? []))] };
    if (refs.length > 1) result.references = refs;
    if (refs.some((r) => r.invalidated)) result.invalidated = true;
    if (
      result.invalidated ||
      refs.some(
        (r) => r.status !== first.status || !isDeepStrictEqual(r.condition, first.condition),
      )
    ) {
      result.status = 'UNKNOWN';
      result.reason = result.invalidated ? '对照已失效' : '同一根因有相互冲突的证据';
    }
    registry.set(key, result);
  }
  for (const required of expected) {
    const key = positionKey(required);
    const found = registry.get(key);
    if (!found)
      registry.set(key, { ...required, missing: true, status: 'UNKNOWN', reason: '缺少预期位置' });
    else {
      assert(required.variant === found.variant, '预设根因类型变化');
      if (
        required.condition !== undefined &&
        !isDeepStrictEqual(required.condition, found.condition)
      ) {
        found.status = 'UNKNOWN';
        found.reason = '适用条件与预登记不符';
      }
      found.required = required.required ?? true;
    }
  }
  return [...registry.values()];
}

function ratio(numerator, denominator) {
  return { numerator, denominator, value: denominator ? numerator / denominator : null };
}

function metrics(direction, rules, positions) {
  const rows = positions.filter((r) => !r.invalidated);
  const states =
    direction === 'generation'
      ? Object.keys(rubric.states)
      : [...new Set(Object.values(reviewStates).flat())];
  const counts = Object.fromEntries(
    states.map((s) => [s, rows.filter((r) => r.status === s).length]),
  );
  const decided =
    direction === 'generation'
      ? counts.PASS + counts.FAIL + counts.EXEMPT
      : rows.length - counts.UNKNOWN;
  const triggered = new Set(
    rows
      .filter(
        (r) =>
          !r.missing &&
          r.status !== 'NOT_TRIGGERED' &&
          (r.status !== 'UNKNOWN' || r.triggered === true || direction === 'review'),
      )
      .map((r) => r.rule),
  );
  const common = {
    counts,
    excluded: positions.length - rows.length,
    missing: rows.filter((row) => row.missing).length,
    triggered: ratio(triggered.size, Object.keys(rules).length),
    determined: ratio(decided, rows.length),
  };
  if (direction === 'review') {
    const control = (variant) => {
      const all = rows.filter((row) => row.variant === variant);
      const known = all.filter((row) => row.status !== 'UNKNOWN');
      return {
        coverage: ratio(known.length, all.length),
        rate: ratio(known.filter((r) => r.status === 'FALSE_POSITIVE').length, known.length),
      };
    };
    const ordinary = control('pass');
    const exempt = control('exempt');
    const violations = rows.filter((row) => row.variant === 'fail');
    const located = counts.HIT + counts.LOCATED;
    const recognized = located + counts.MISLOCATED;
    // 同一项目、条款和重复内，必须既定位反例又放行所有有效对照。
    const pairs = violations.flatMap((row) => {
      const controls = rows.filter(
        (other) =>
          other.rule === row.rule && other.repeat === row.repeat && other.variant !== 'fail',
      );
      if (!controls.length) return [];
      return [
        ['HIT', 'LOCATED'].includes(row.status) &&
          controls.every((item) => item.status === 'CLEAR'),
      ];
    });
    return {
      ...common,
      rootDetection: ratio(recognized, violations.length),
      location: ratio(located, recognized),
      completeEvidence: ratio(counts.HIT, recognized),
      detection: ratio(counts.HIT, violations.length),
      paired: ratio(pairs.filter(Boolean).length, pairs.length),
      falsePositive: ordinary.rate,
      exceptionFalsePositive: exempt.rate,
      ordinaryCoverage: ordinary.coverage,
      exceptionCoverage: exempt.coverage,
    };
  }
  return { ...common, compliance: ratio(counts.PASS, counts.PASS + counts.FAIL) };
}

export function summarize(direction, rules, rows) {
  const perRule = Object.entries(rules).map(([rule, domain]) => ({
    rule,
    domain,
    ...metrics(
      direction,
      { [rule]: domain },
      rows.filter((r) => r.rule === rule),
    ),
  }));
  const totals = metrics(direction, rules, rows);
  if (direction === 'review') return { ...totals, perRule };
  const domains = [];
  for (const [domain, items] of Map.groupBy(perRule, (r) => r.domain)) {
    const included = items.filter((r) => r.compliance.value !== null);
    const sum = included.reduce((acc, r) => acc + r.compliance.value, 0);
    domains.push({
      domain,
      mean: ratio(sum, included.length),
      omitted: items.filter((r) => r.compliance.value === null).map((r) => r.rule),
    });
  }
  return { ...totals, perRule, domains };
}
