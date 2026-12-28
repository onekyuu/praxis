import { batchLink } from './batch.mjs';
import { usageLines } from './usage.mjs';

const plain = (v) =>
  String(v)
    .replace(/\s+/g, ' ')
    .replace(/[\\|`<>\[\]*_]/g, '\\$&');
const cell = (values) => '| ' + values.map(plain).join(' | ') + ' |';
function fraction(rate) {
  if (!rate) return '—';
  const value = rate.value === null ? '不可计算' : (rate.value * 100).toFixed(1) + '%';
  return rate.numerator + '/' + rate.denominator + '（' + value + '）';
}

function summary(side, label) {
  const lines = ['', '## ' + label, ''];
  for (const metric of side.totals) {
    lines.push(
      '### ' +
        plain(metric.project) +
        ' · ' +
        (metric.direction === 'review' ? '只读审查' : '源码生成') +
        ' · 序号 ' +
        metric.repeats.join('、'),
      '',
      '| 条款 | 触发覆盖 | 有效判定 | 遵守 | 根因检出 | 有效定位 | 完整证据 | 完整检出 | 定位违规且放行对照 | 普通误报 | 例外误报 | 未决 | 未触发 | 缺件 | 排除 |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: |',
    );
    for (const r of [metric, ...metric.perRule]) {
      lines.push(
        cell([
          r.rule ?? '原始合计',
          fraction(r.triggered),
          fraction(r.determined),
          fraction(r.compliance),
          fraction(r.rootDetection),
          fraction(r.location),
          fraction(r.completeEvidence),
          fraction(r.detection),
          fraction(r.paired),
          fraction(r.falsePositive),
          fraction(r.exceptionFalsePositive),
          r.counts.UNKNOWN,
          r.counts.NOT_TRIGGERED ?? '—',
          r.missing,
          r.excluded,
        ]),
      );
    }
    lines.push(
      '',
      Object.entries(metric.counts)
        .map(([key, n]) => key + ' ' + n)
        .join('，') + '。',
      '',
    );
    if (metric.direction === 'review')
      lines.push(
        '普通合规判定覆盖 ' +
          fraction(metric.ordinaryCoverage) +
          '，合法例外判定覆盖 ' +
          fraction(metric.exceptionCoverage) +
          '。',
        '',
      );
    for (const { domain, mean, omitted } of metric.domains ?? []) {
      lines.push(
        plain(domain) +
          ' 条款等权遵守率为 ' +
          (mean.value === null ? '不可计算' : (mean.value * 100).toFixed(1) + '%') +
          '，计入 ' +
          mean.denominator +
          ' 条。' +
          (omitted.length ? '无有效分母，未计入 ' + omitted.map(plain).join('、') + '。' : ''),
      );
    }
  }
  for (const s of side.samples) {
    if (s.source)
      lines.push(
        '',
        '- ' +
          plain(s.project) +
          ' 第 ' +
          s.repeat +
          ' 次证据见 [' +
          s.source.batch +
          '](' +
          batchLink(s.source.batch, 'results.json') +
          ') ' +
          plain(s.source.id ?? '') +
          '。',
      );
    if (s.excluded?.length)
      lines.push('- 范围外项目包括 ' + s.excluded.map(plain).join('、') + '。');
    for (const extra of s.extras ?? [])
      lines.push('- 单独核实的额外根因 ' + plain(extra.root) + '，不计入预设命中。');
    for (const issue of s.issues ?? []) lines.push('- ' + plain(issue));
  }
  lines.push('', '### 用量', '', ...usageLines(side.usage));
  return lines;
}

function describe(row) {
  if (!row) return '缺失';
  return [row.status, ...(row.locations ?? [])].join(' ');
}

export function comparisonReport(result) {
  const { baseline, candidate, pairs, blockers } = result;
  const lines = [
    '# 项目源码验收对照',
    '',
    candidate
      ? blockers.length
        ? '**候选验收受阻。**'
        : '**所登记检查未发现阻断项。**'
      : '**仅有基线，未作版本比较。**',
    '离线复算已完成，未采纳产品变更。功能运行和用量不参与质量判定。[完整计数与逐项证据](results.json)',
    '',
  ];
  if (blockers.length)
    lines.push('## 阻断原因', '', ...blockers.map((reason) => '- ' + plain(reason)), '');
  for (const p of pairs) {
    lines.push(
      '### ' +
        plain(p.project) +
        ' · ' +
        (p.direction === 'generation' ? '生成' : '审查') +
        ' · 第 ' +
        p.repeat +
        ' 次',
      '',
    );
    if (p.reason) {
      lines.push(p.status + '，' + plain(p.reason), '');
      continue;
    }
    const grouped = Object.groupBy(p.changes, (r) => r.status);
    lines.push(
      Object.entries(grouped)
        .map(([status, rows]) => status + ' ' + rows.length)
        .join('，') + '。',
      '',
      '| 条款与责任 | 结论 | 基线 | 候选 | 依据 |',
      '| --- | --- | --- | --- | --- |',
    );
    for (const row of p.changes) {
      lines.push(
        cell([
          row.rule + ' ' + row.responsibility,
          row.status,
          describe(row.before),
          describe(row.after),
          row.reason,
        ]),
      );
    }
    lines.push('');
  }
  lines.push(...summary(baseline, '基线'));
  if (candidate) lines.push(...summary(candidate, '候选'));
  return lines.join('\n') + '\n';
}
