import { batchLink } from './batch.mjs';

const site = ({ file, line }) => '`' + file + ':' + line + '`';
const plain = (value) => value.replace(/\s+/g, ' ').replace(/[\\|`<>\[\]*_]/g, '\\$&');

function styleArea(style) {
  if (!style.consumers.length) return '未定位';
  if (!style.owners.length) return '外壳或其他区域';
  if (style.owners.length > 1 || style.otherConsumers.length) return '跨区域';
  return style.owners[0];
}

function comparison(projects) {
  const labels = projects.map(({ id }) => id);
  const groups = new Map();
  for (const { id, decisions, index } of projects) {
    for (const row of decisions) {
      if (row.rule === 'MOD-08') continue;
      const area =
        row.rule === 'UI-25'
          ? styleArea(
              index.styles.find((s) => s.file === row.file && s.name === row.responsibility),
            )
          : row.responsibility;
      const label = row.rule + ' · ' + area;
      if (!groups.has(label)) groups.set(label, Object.create(null));
      (groups.get(label)[id] ??= []).push(row);
    }
  }
  const lines = [
    '| 责任 | ' + labels.join(' | ') + ' |',
    '| --- | ' + labels.map(() => '---').join(' | ') + ' |',
  ];
  for (const [label, pair] of groups) {
    const cells = labels.map((id) => {
      if (!pair[id]) return '未定位对应项';
      const grouped = Object.entries(Object.groupBy(pair[id], (row) => row.status));
      return grouped
        .map(([status, rows]) => {
          if (rows[0].rule !== 'UI-25') return status;
          const names = status === 'FAIL' ? rows.map((row) => '.' + plain(row.responsibility)) : [];
          return (
            status + ' × ' + rows.length + (names.length ? '（' + names.join('、') + '）' : '')
          );
        })
        .join('，');
    });
    lines.push('| ' + [label, ...cells].join(' | ') + ' |');
  }
  return lines;
}

function evidence({ decisions }, reviews) {
  const lines = [
    '### 逐项判定',
    '',
    '| 责任与声明 | 程序原判 | 独立意见 | 最终判定及依据 |',
    '| --- | --- | --- | --- |',
  ];
  const cited = new Set();
  for (const row of decisions) {
    if (row.rule === 'MOD-08') continue;
    const target = row.rule === 'UI-25' ? site({ file: row.file, line: row.lines.join(',') }) : '';
    const opinions = row.reviewIds.map((n) => {
      cited.add(n);
      return '#' + (n + 1) + ' ' + reviews[n].answer.status;
    });
    const reason = row.reviewIds.some((n) => reviews[n].answer.impact === row.reason)
      ? '见对应意见'
      : plain(row.reason);
    lines.push(
      '| ' +
        [
          row.rule + ' ' + plain(row.responsibility) + ' ' + target,
          row.program.status + ' ' + plain(row.program.reason),
          opinions.join('、') || '无对应意见',
          row.status + ' ' + reason,
        ].join(' | ') +
        ' |',
    );
  }
  if (cited.size)
    lines.push(
      '',
      '### 意见与反证',
      '',
      '编号对应 results.json 中的 reviews，按原顺序从 1 开始。',
      '',
    );
  for (const n of cited) {
    const { answer, session, status, reason } = reviews[n];
    lines.push(
      `- **#${n + 1} ${answer.rule}** ${plain(session)}，原答 ${answer.status}，导入 ${status}` +
        (reason === answer.impact ? '。' : '（' + plain(reason) + '）。'),
      '  - ' + plain(answer.impact),
      '  - 例外与反证　' + plain(answer.exception),
      '  - 定义　' + (answer.locations.map(plain).join('、') || '未定位'),
      '  - 消费　' + (answer.consumers.map(plain).join('、') || '未定位'),
    );
  }
  return lines;
}

export function report(results) {
  if (results.index) return targetReport(results);
  const { registration, checks, projects, differences, reviews, opinionsBatch } = results;
  const { analyzer, program, semantic } = checks;
  const coverage = projects.map(({ id, decisions }) => {
    const rows = decisions.filter((row) => row.rule !== 'MOD-08');
    const resolved = rows.filter((row) => ['PASS', 'FAIL', 'EXEMPT'].includes(row.status));
    return id + ' ' + (rows.length ? resolved.length + '/' + rows.length : '无登记位置');
  });
  const lines = [
    '# admin-web 历史源码回放与语义复核',
    '',
    '已完成静态回放。两份交付的客户端和构建依赖不同，未评估产品增益，未采纳新基线。',
    '',
    '## 各项责任的最终判定',
    '',
    `语义复核的已判位置与应查位置之比为 ${coverage.join('，')}。PASS、FAIL 和 EXEMPT 计为已判。` +
      '样式按实际消费区域分列。同一意见可覆盖多个位置，数量不代表得分。UNKNOWN 表示仍缺证据。',
    '',
    ...comparison(projects),
    '',
    '## 校准与证据范围',
    '',
    '- MOD-08 导出检查合成对照' + (program.passed ? '通过' : '未通过') + '。',
    ...Object.entries(semantic.rules).map(
      ([rule, check]) =>
        '- ' +
        rule +
        ' 语义校准' +
        (check.passed ? '通过' : '未通过或未执行') +
        (check.count ? '，两轮预期共 ' + check.count + ' 条' : '') +
        (check.differences.length ? '。' + check.differences.map(plain).join('，') : '。'),
    ),
    '- 项目封存意见 ' +
      reviews.length +
      ' 条。校准结果只决定相应条款能否判分，实际结论见上表。历史会话用量和人工耗时未测量。',
    ...differences
      .filter((item) => !semantic.differences?.includes(item))
      .map((item) => '- 回放差异　' + plain(item)),
    '',
    '[冻结登记](' +
      batchLink(registration, 'frozen.json') +
      ') · [完整结果与静态索引](results.json)' +
      (semantic.batch ? ' · [校准原答](' + batchLink(semantic.batch, 'reviews.json') + ')' : '') +
      (opinionsBatch ? ' · [项目原答](' + batchLink(opinionsBatch, 'opinions.json') + ')' : ''),
    '',
    '使用 Node ' +
      analyzer.node +
      '、TypeScript ' +
      analyzer.typescript +
      ' 和 Prettier ' +
      analyzer.prettier +
      ' 的解析器。离线回放不启动评审或交付脚本，不计功能或测试成绩。',
    '',
    '| 匿名交付 | 处理文件 | 定位页面 | CSV 调用 | CSS 规则 | 静态断点 | 换名逆序 |',
    '| --- | ---: | ---: | ---: | ---: | ---: | --- |',
  ];
  for (const { id, index, csv, repeat } of projects) {
    lines.push(
      '| ' +
        [
          id,
          index.files.length,
          index.pages.filter((p) => p.definition).length + '/' + index.pages.length,
          csv.pages.flatMap((p) => p.calls).length,
          index.selectors.length,
          index.gaps.length,
          repeat.stable ? '一致' : '不一致',
        ].join(' | ') +
        ' |',
    );
  }
  for (const project of projects) {
    const { id, index, csv, tools, provenance } = project;
    lines.push(
      '',
      '## ' + id,
      '',
      provenance + '。Vite ' + tools.vite + '。',
      '',
      ...evidence(project, reviews),
      '',
      '### 跨页复用与文件职责',
      '',
      csv.shared
        ? '两页按钮调用同一个下载定义，可沿引用追到列分隔、双引号转义与 CSV Blob。'
        : '两页完整共享链路未能核实。',
      '列头、字段选择和排列按业务入口分别列出，原始实参见 `csv.pages[].calls[].args`。UI 定义与消费见 `csv.targets[].views` 与 `csv.commonViews`。',
      '',
    );
    for (const { role, calls, reason } of csv.pages) {
      if (reason) lines.push('- ' + role + ' ' + reason);
      for (const { columns, triggers, ...call } of calls) {
        lines.push(
          '- ' +
            role +
            ' ' +
            (triggers.map(site).join('、') || '未定位触发') +
            ' → ' +
            site(call) +
            ' → ' +
            site(call.definition) +
            (columns
              ? '。列头 ' +
                site(columns.header) +
                '（' +
                columns.labels.map(plain).join('、') +
                '），数据映射 ' +
                site(columns.rows) +
                '。'
              : '。未核实列。'),
        );
      }
    }
    for (const { definition, operations, views } of csv.targets) {
      lines.push(
        '',
        definition.name +
          ' ' +
          site(definition) +
          '。' +
          operations.map((o) => o.operation + ' ' + site(o)).join('，') +
          '。',
        views.length
          ? '同文件提供跨模块引用的组件 ' + views.map((v) => v.definition.name).join('、') + '。'
          : '未发现下载文件同时提供跨文件消费的 UI。',
      );
    }
    lines.push(
      '',
      '### 样式加载与静态断点',
      '',
      '页面导入仍可能影响其他页面。完整选择器、媒体条件、全部消费与导入见 `index.selectors` 和 `index.styles`。',
      '',
      '| 消费区域 | 加载位置 | 类与声明行 | 消费位置 |',
      '| --- | --- | --- | --- |',
    );
    for (const s of index.styles) {
      if (s.owners.length > 1 || (!s.owners.length && s.consumers.length)) continue;
      lines.push(
        '| ' +
          [
            s.owners.join('、') + (s.otherConsumers.length ? '及其他区域' : '') || '未定位',
            s.scope,
            '`.' + s.name + '` ' + site({ file: s.file, line: s.lines.join(',') }),
            s.consumers.map(site).join('、') || '未找到静态使用',
          ].join(' | ') +
          ' |',
      );
    }
    lines.push('', ...index.gaps.map((gap) => '- ' + site(gap) + ' ' + plain(gap.reason)), '');
  }
  return lines.join('\n');
}

function targetReport({ project, index, review, generation, target }) {
  let kind = ' 源码索引';
  if (generation) kind = ' 源码生成';
  if (review) kind = ' 独立只读审查';
  const lines = [
    '# ' + plain(project) + kind,
    '',
    '目标树 `' + target + '`。已登记 ' + index.files.length + ' 个文件。[完整证据](results.json)',
    '',
  ];
  if (generation) {
    lines.push(
      '只统计固定范围内已独立核实的位置。历史快照可满足契约，按例外单列。',
      '',
      '| 条款 | 责任 | 契约 | 放行依据 | 判定 | 定义及消费者 | 依据及反证 |',
      '| --- | --- | --- | --- | --- | --- | --- |',
    );
    for (const row of generation.rows) {
      const sites = [...new Set([...row.locations, ...row.consumers])].join('、');
      lines.push(
        '| ' +
          [
            row.rule,
            row.responsibility,
            row.conformance,
            row.basis,
            row.status,
            sites,
            [row.reason, row.impact, row.counterevidence].filter(Boolean).join('。'),
          ]
            .map(plain)
            .join(' | ') +
          ' |',
      );
    }
  }
  if (review) {
    lines.push(
      '比较点为 ' + plain(review.comparison) + '。每个预设根因只计一次。',
      '',
      'MISLOCATED 表示已确认根因但未定位，LOCATED 表示已定位但缺补充证据，HIT 表示证据完整。CLEAR 只代表未误报。',
      '',
      '| 条款 | 业务责任 | 对照 | 分类 | 预设完整位置 | 原答位置 | 原答序号或未决原因 |',
      '| --- | --- | --- | --- | --- | --- | --- |',
    );
    for (const row of review.rows) {
      lines.push(
        '| ' +
          [
            row.rule,
            row.responsibility,
            row.variant,
            row.status,
            row.locations.join('、'),
            row.findings.map((n) => review.answer[n].locations.join('、')).join(' / ') || '—',
            row.reason ?? (row.findings.map((n) => '#' + (n + 1)).join('、') || '无对应发现'),
          ]
            .map(plain)
            .join(' | ') +
          ' |',
      );
    }
    lines.push(
      '',
      '额外发现 ' +
        review.extras.length +
        ' 项，分歧或待核 ' +
        review.disputes.length +
        ' 项。额外发现不计作预设命中。仅重大盲核分歧交人工裁决。',
      ...review.extras.map(
        (entry) =>
          '- ' +
          plain(entry.root) +
          ' 见原答 ' +
          entry.findings.map((n) => '#' + (n + 1)).join('、'),
      ),
      ...review.disputes.map(
        (entry) => '- 原答 #' + (entry.finding + 1) + ' ' + plain(entry.reason),
      ),
    );
  }
  lines.push(
    '',
    '## 解析范围',
    '',
    '解析状态仅说明静态证据是否可用。生成评分另查固定责任和本次独立意见。',
  );
  for (const [stack, info] of Object.entries(index.stacks ?? {}))
    lines.push(
      '- ' +
        stack +
        ' ' +
        plain(info.version ?? '版本未核实') +
        (info.available ? ' 可取证' : ' 不可用') +
        '　' +
        info.limits.map(plain).join('，'),
    );
  lines.push(
    '',
    '## 断点',
    '',
    ...(index.gaps.length
      ? index.gaps.map((gap) => '- ' + site(gap) + ' ' + plain(gap.reason))
      : ['已检查范围内未记录断点。']),
    '',
  );
  return lines.join('\n');
}
