import { isDeepStrictEqual } from 'node:util';

const csvRoles = ['行程', '日志'];
const same = (a, b) => a.file === b.file && a.line === b.line && a.name === b.name;
const contains = (fn, site) =>
  fn.file === site.file && site.line >= fn.line && site.line <= fn.endLine;

export function inspectAdmin(index) {
  const functions = index.definitions.filter((item) => item.kind === 'function');
  function enclosing(site) {
    return functions.filter((fn) => contains(fn, site)).at(-1);
  }
  const downloads = functions.filter((fn) =>
    index.operations.some((op) => op.operation === 'CSV Blob' && enclosing(op) === fn),
  );
  const components = [];
  for (const ref of index.references.filter((r) => r.kind === 'jsx')) {
    if (ref.file === ref.definition.file) continue;
    let item = components.find((item) => same(item.definition, ref.definition));
    if (!item) {
      item = { definition: ref.definition, consumers: [] };
      components.push(item);
    }
    item.consumers.push({ file: ref.file, line: ref.line });
  }
  const pages = csvRoles.map((role) => {
    const page = index.pages.find((p) => p.role === role);
    const calls = [];
    if (page.definition) {
      for (const ref of index.references) {
        if (
          ref.kind !== 'call' ||
          !contains(page.definition, ref) ||
          !downloads.some((d) => same(d, ref.definition))
        )
          continue;
        const handler = enclosing(ref);
        const triggers = index.references.filter(
          (usage) =>
            usage.attribute === 'onClick' &&
            handler &&
            same(handler, usage.definition) &&
            contains(page.definition, usage),
        );
        calls.push({ ...ref, triggers });
      }
    }
    return { role, calls, reason: page.reason ?? (!calls.length ? '未定位下载调用' : undefined) };
  });
  const calls = pages.flatMap((p) => p.calls);
  const targets = downloads
    .filter((fn) => calls.some((r) => same(fn, r.definition)))
    .map((fn) => {
      const helpers = functions.filter((helper) =>
        index.references.some((r) => contains(fn, r) && same(r.definition, helper)),
      );
      const operations = index.operations.filter((op) => [fn, ...helpers].includes(enclosing(op)));
      const views = components.filter((item) => item.definition.file === fn.file);
      return { definition: fn, helpers, operations, views };
    });
  const full = pages.every((p) => p.calls.length && p.calls.every((c) => c.triggers.length));
  const operations = targets[0]?.operations ?? [];
  const shared =
    full &&
    targets.length === 1 &&
    ['列分隔', '双引号转义'].every((action) => operations.some((op) => op.operation === action)) &&
    operations.some(
      (name) =>
        name.operation === '下载文件名' &&
        operations.some((click) => click.operation === 'click 调用' && same(click.link, name.link)),
    );
  const commonViews = components.filter((item) =>
    csvRoles.every((role) =>
      item.consumers.some(
        (use) => use.file === index.pages.find((p) => p.role === role).definition?.file,
      ),
    ),
  );
  return { pages, targets, shared, commonViews };
}

export function checkReplay(project, expected) {
  const { index, csv } = project;
  const issues = [];
  if (!expected) return ['缺少独立预期'];
  for (const item of index.files) {
    if (item.status === 'unknown') issues.push(item.file + ' 解析失败');
  }
  for (const page of index.pages) {
    if (!page.definition) issues.push(page.role + ' ' + page.reason);
  }
  if (!csv.shared) issues.push('跨页面同一编码与下载调用未证实');
  for (const { role, calls } of csv.pages) {
    if (
      !isDeepStrictEqual(
        calls.map((call) => call.line),
        expected.calls[role],
      )
    )
      issues.push(role + ' 调用位置不符');
    for (const call of calls) {
      if (
        !call.triggers.length ||
        call.columns?.header.file !== call.file ||
        call.columns?.rows.file !== call.file
      )
        issues.push(role + ' 第 ' + call.line + ' 行的导出触发或业务列缺证');
    }
  }
  if (
    !csv.commonViews.length ||
    csv.targets.some((target) => Boolean(target.views.length) !== expected.mixed)
  )
    issues.push('通用 UI 消费证据缺失或与下载同文件的情况不符');
  for (const [name, scope] of Object.entries(expected.styles)) {
    const styles = index.styles.filter((s) => s.name === name);
    if (
      styles.length !== 1 ||
      styles[0].scope !== scope ||
      styles[0].owners.length !== 1 ||
      styles[0].otherConsumers.length
    )
      issues.push('.' + name + ' 页面归属未能核对');
  }
  return issues;
}

const site = ({ file, line }) => file + ':' + line;

// 给复核者定位定义和消费，不向材料传入程序原判、合规预期或组别。
export function responsibilities(index, csv) {
  const rows = [];
  function add(rule, key, responsibility, locations, consumers, reason, details = {}) {
    const program = { status: 'UNKNOWN', reason };
    rows.push({
      rule,
      key,
      responsibility,
      locations: [...new Set(locations)],
      consumers: [...new Set(consumers)],
      ...details,
      program,
      reviewIds: [],
      ...program,
    });
  }
  const download = csv.targets.map((t) => site(t.definition));
  const calls = csv.pages.flatMap((page) => page.calls.map(site));
  const views = csv.commonViews;
  add(
    'MOD-03',
    'module',
    '下载与通用 UI',
    [...download, ...views.map((v) => site(v.definition))],
    [...calls, ...views.flatMap((v) => v.consumers.map(site))],
    '已索引下载与 UI 调用，独立变化原因需复核',
  );
  add(
    'MOD-33',
    'shared',
    '跨页编码',
    [...download, ...csv.targets.flatMap((t) => t.helpers.map(site))],
    calls,
    csv.shared ? '两页指向同一下载和编码实现，需核对共同契约' : '未能证明两页共享完整链路',
  );
  for (const page of csv.pages) {
    add(
      'MOD-33',
      page.role,
      page.role + '导出列',
      page.calls.flatMap((c) => (c.columns ? [site(c.columns.header), site(c.columns.rows)] : [])),
      page.calls.flatMap((c) => [site(c), ...c.triggers.map(site)]),
      page.reason ?? '已定位调用，需核对业务列所有者',
    );
  }
  for (const [i, style] of index.styles.entries()) {
    add(
      'UI-25',
      's' + (i + 1),
      style.name,
      style.lines.map((line) => site({ file: style.file, line })),
      style.consumers.map(site),
      style.scope === '未定位' ? '缺少加载或静态消费证据' : '已定位加载与消费，需核对实际变化原因',
      { file: style.file, lines: style.lines, imports: style.imports.map(site) },
    );
  }
  return rows;
}
