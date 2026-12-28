export const nextConfig = /^next\.config\.(?:js|mjs|ts)$/;
const defaults = ['tsx', 'ts', 'jsx', 'js'];
const appEntries = new Set([
  'page',
  'layout',
  'route',
  'loading',
  'error',
  'global-error',
  'not-found',
  'template',
  'default',
]);

// 仅采信直接导出的对象字面量，不运行插件、配置函数或环境分支。
export function pageExtensions(ts, source) {
  const [statement] = source.statements;
  if (!statement || source.statements.length !== 1) return null;
  let value = statement.expression;
  if (
    ts.isExpressionStatement(statement) &&
    ts.isBinaryExpression(value) &&
    value.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    value.left.getText() === 'module.exports'
  ) {
    value = value.right;
  } else if (!ts.isExportAssignment(statement)) return null;
  if (
    !ts.isObjectLiteralExpression(value) ||
    value.properties.some((p) => !p.name || ts.isComputedPropertyName(p.name))
  )
    return null;
  const properties = value.properties.filter((p) => p.name.text === 'pageExtensions');
  if (!properties.length) return defaults;
  const extensions = properties[0].initializer;
  if (
    properties.length !== 1 ||
    !extensions ||
    !ts.isArrayLiteralExpression(extensions) ||
    !extensions.elements.length ||
    !extensions.elements.every((e) => ts.isStringLiteralLike(e) && /^[\w.-]+$/.test(e.text))
  )
    return null;
  return extensions.elements.map((e) => e.text);
}

export function indexNext(files, index) {
  const names = [...files.keys()].sort();
  const configs = names.filter((file) => nextConfig.test(file));
  const manifest = json('package.json');
  const declared = manifest?.dependencies?.next ?? manifest?.devDependencies?.next;
  if (!declared && !configs.length) return;
  const locked = json('package-lock.json')?.packages?.['node_modules/next']?.version;
  const version = locked ?? declared;
  const extensions = configs.length ? index.pageExtensions : defaults;
  const known = typeof version === 'string' && /^15\.\d+\.\d+$/.test(version);
  const next = {
    version: typeof version === 'string' ? version : null,
    available: known && configs.length <= 1 && Boolean(extensions),
    limits: ['基于 Next.js 15 文件约定。未运行配置，未验证重写、构建产物或浏览器级联。'],
    entries: [],
    routes: [],
    pages: [],
  };
  if (!known)
    index.gaps.push({
      file: 'package.json',
      line: 1,
      reason: 'Next.js 版本未锁定或未核对该主版本',
    });
  if (configs.length > 1 || !extensions) {
    index.gaps.push({
      file: configs[0],
      line: 1,
      reason: '不能静态确定 Next.js pageExtensions，未判定路由入口',
    });
  }
  if (!next.available) {
    for (const entry of index.exports) {
      if (entry.name === 'default' && /^(?:src\/)?(?:app|pages)\//.test(entry.file)) {
        entry.status = 'UNKNOWN';
        entry.reason = 'Next.js 版本或路由配置未核实';
      }
    }
    return next;
  }
  next.pageExtensions = extensions;
  for (const router of ['app', 'pages']) {
    const root = names.some((file) => file.startsWith(router + '/'))
      ? router + '/'
      : 'src/' + router + '/';
    for (const file of names) {
      if (!file.startsWith(root)) continue;
      const ext = extensions.find((ext) => file.endsWith('.' + ext));
      if (!ext) continue;
      const segments = file.slice(root.length, -ext.length - 1).split('/');
      let kind = 'page';
      if (router === 'app') {
        kind = segments.pop();
        if (!appEntries.has(kind) || segments.some((part) => part.startsWith('_'))) continue;
        if (segments.some((part) => /^\(\.+\)/.test(part))) {
          index.gaps.push({ file, line: 1, reason: '拦截路由需结合调用上下文核实' });
          continue;
        }
      } else {
        if (segments.length === 1 && ['_app', '_document', '_error'].includes(segments[0]))
          kind = segments[0];
        if (segments[0] === 'api') kind = 'api';
        if (segments.at(-1) === 'index') segments.pop();
      }
      const path =
        '/' + segments.filter((part) => router === 'pages' || !/^\(.*\)$|^@/.test(part)).join('/');
      const binding = index.exports.find(
        (entry) => entry.file === file && entry.name === 'default',
      );
      const route = {
        file,
        line: binding?.line ?? 1,
        router,
        kind,
        path,
        dynamic: path.includes('['),
      };
      next.routes.push(route);
      next.entries.push(file);
      if (route.dynamic)
        index.gaps.push({
          file,
          line: route.line,
          reason: '动态路由仅定位到模板 ' + path + '，未枚举实际参数',
        });
      if (kind === 'route') continue;
      if (binding?.definition) {
        binding.status = 'EXEMPT';
        binding.reason = 'Next.js ' + router + ' 路由文件约定（' + kind + '）';
      }
      if (kind !== 'page') continue;
      const target = binding?.definition;
      const definition =
        target &&
        index.definitions.find(
          (d) =>
            d.file === target.file && d.line === target.line && d.name === target.name && d.hasView,
        );
      if (!definition)
        index.gaps.push({ file, line: route.line, reason: '页面默认视图不可静态定位' });
      next.pages.push({
        role: path,
        uses: [route],
        ...(definition ? { definition } : { status: 'UNKNOWN', reason: '缺少页面视图证据' }),
      });
    }
  }
  for (const entry of index.imports) {
    if (!entry.target?.endsWith('.css')) continue;
    const route = next.routes.find((r) => r.file === entry.file && r.router === 'pages');
    if (route && route.kind !== '_app' && !entry.target.endsWith('.module.css'))
      index.gaps.push({
        file: entry.file,
        line: entry.line,
        reason: 'Pages Router 全局样式未由 _app 引入，需核实加载约束',
      });
  }
  return next;

  function json(file) {
    if (index.files.some((item) => item.file === file && item.status === 'parsed'))
      return JSON.parse(files.get(file));
  }
}
