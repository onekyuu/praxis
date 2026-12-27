const roles = {
  generation: '开发',
  review: '审查',
  delegation: '委派',
  verification: '独立复核',
  calibration: '校准',
  setup: '环境准备',
};
const fields = {
  tokens: '总 token',
  uncachedInput: '非缓存输入',
  toolEvents: '工具事件',
  seconds: '累计秒',
};

export function usageSummary(samples) {
  const gaps = new Set();
  const records = [];
  if (!samples.length) gaps.add('没有可核实的用量样本');
  for (const sample of samples) {
    if (!Array.isArray(sample?.usage) || !sample.usage.length) {
      gaps.add('样本缺少会话用量');
      continue;
    }
    for (const row of sample.usage) {
      if (typeof row?.session !== 'string' || !row.session.trim()) {
        gaps.add('记录缺少会话标识');
        continue;
      }
      records.push(row);
    }
  }
  let missing = gaps.size > 0;
  const sessions = [];
  for (const [session, rows] of Map.groupBy(records, (row) => row.session)) {
    const merged = { session };
    for (const field of ['role', 'reused', ...Object.keys(fields)]) {
      const values = new Set(rows.map((row) => row[field]).filter((v) => v != null));
      if (values.size > 1)
        gaps.add(
          '同一会话的' + (fields[field] ?? (field === 'role' ? '角色' : '复用状态')) + '记录冲突',
        );
      if (values.size === 1) merged[field] = values.values().next().value;
    }
    if (typeof merged.role !== 'string' || !Object.hasOwn(roles, merged.role)) {
      gaps.add('会话角色缺失或无效');
      missing = true;
      continue;
    }
    if (typeof merged.reused !== 'boolean') gaps.add('会话复用状态未知');
    for (const [field, label] of Object.entries(fields)) {
      const value = merged[field];
      if (
        (field === 'seconds' ? Number.isFinite(value) : Number.isSafeInteger(value)) &&
        value >= 0
      )
        continue;
      gaps.add(label + '缺测或无效');
      merged[field] = null;
    }
    sessions.push(merged);
  }
  const byRole = {};
  for (const [role, rows] of Map.groupBy(sessions, (row) => row.role))
    byRole[role] = totals(rows, missing);
  const regular = sessions.filter((s) => s.role !== 'calibration' && s.role !== 'setup');
  return { ...totals(regular, missing), byRole, gaps: [...gaps].sort() };
}

function totals(rows, missing) {
  function sum(records, partial) {
    const total = {
      sessions: records.length || (partial ? null : 0),
      incomplete: partial ? ['sessions'] : [],
    };
    for (const key of Object.keys(fields)) {
      const values = records.map((record) => record[key]).filter((v) => v !== null);
      if (partial || values.length !== records.length) total.incomplete.push(key);
      total[key] =
        !values.length && total.incomplete.includes(key) ? null : values.reduce((a, b) => a + b, 0);
    }
    return total;
  }
  return {
    fresh: sum(
      rows.filter((row) => row.reused === false),
      missing || rows.some((row) => typeof row.reused !== 'boolean'),
    ),
    includingReuse: sum(rows, missing),
  };
}

export function usageLines(summary) {
  const lines = [
    '| 角色 | 范围 | 会话 | ' + Object.values(fields).join(' | ') + ' |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: |',
  ];
  for (const [role, label] of Object.entries({ total: '合计（不含校准与环境准备）', ...roles })) {
    const pair = role === 'total' ? summary : summary.byRole[role];
    if (!pair) continue;
    for (const [range, values] of [
      ['新增', pair.fresh],
      ['含复用', pair.includingReuse],
    ]) {
      const cells = ['sessions', ...Object.keys(fields)].map((key) => {
        if (values[key] === null) return '未知';
        return (values.incomplete.includes(key) ? '≥' : '') + values[key];
      });
      lines.push('| ' + [label, range, ...cells].join(' | ') + ' |');
    }
  }
  if (summary.gaps.length)
    lines.push('', '用量缺口为' + summary.gaps.join('、') + '。≥ 表示已知下界。');
  return lines;
}
