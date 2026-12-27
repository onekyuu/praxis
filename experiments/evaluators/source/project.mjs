import assert from 'node:assert/strict';
import { posix } from 'node:path';
import { parsers as html } from 'prettier/plugins/html';
import { parsers as css } from 'prettier/plugins/postcss';
import { compiler, rubric } from './snapshot.mjs';
import { indexScripts, script } from './scripts.mjs';
import { indexNext } from './next.mjs';
import { indexServices } from './services.mjs';

export function parserVersions(index) {
  return Object.fromEntries(
    Object.entries(index.stacks ?? {}).map(([name, { version, available, digest }]) => [
      name,
      { version, available, ...(digest && { digest }) },
    ]),
  );
}

export function indexProject(files, { pages, conventions } = {}) {
  const index = indexScripts(
    [...files.keys()].some((file) => script.test(file)) ? compiler() : null,
    files,
    conventions,
  );
  const services = indexServices(files);
  for (const key of ['files', 'imports', 'definitions', 'references', 'gaps'])
    index[key].push(...services[key]);
  const { stacks, routes, resources, errors, workspace } = services;
  if (Object.keys(stacks).length)
    Object.assign(index, { stacks, routes, resources, errors, workspace });
  index.selectors = [];
  index.variables = [];
  const handled = new Set(index.files.map(({ file }) => file));
  for (const [file, text] of files) {
    if (handled.has(file)) continue;
    let status = 'parsed';
    try {
      if (file.endsWith('.css')) readCSS(css.css.parse(text, {}), file);
      else if (file === 'index.html') readEntry(html.html.parse(text, {}));
      else if (file.endsWith('.json') && file !== 'tsconfig.json') JSON.parse(text);
      else {
        index.files.push({
          file,
          status: 'context',
          reason:
            file === 'tsconfig.json' ? '由 TypeScript 读取编译选项' : '保留背景材料，不执行或判分',
        });
        continue;
      }
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      status = 'unknown';
      index.gaps.push({ file, line: error.loc?.start?.line ?? 1, reason: error.message });
    }
    index.files.push({ file, status });
  }
  assert.equal(index.files.length, files.size, '源码清单与处理记录不一致');
  const next = indexNext(files, index);
  if (next) index.stacks = { ...stacks, next };
  const loaded = reachable(
    next?.entries ?? ['index.html'],
    index.imports.filter((item) => !item.typeOnly),
  );
  index.pages =
    next?.pages ??
    (pages ? rubric.pages : []).map((role) => {
      const name = pages[role];
      const uses = index.references.filter(
        (ref) =>
          ref.definition.name === name &&
          loaded.has(ref.file) &&
          loaded.has(ref.definition.file) &&
          (ref.kind === 'jsx' || registeredPage(index, ref, loaded)),
      );
      const definitions = index.definitions.filter(
        (d) =>
          d.name === name &&
          d.hasView &&
          uses.some((ref) => ref.definition.file === d.file && ref.definition.line === d.line),
      );
      if (definitions.length !== 1) {
        return {
          role,
          uses,
          status: 'UNKNOWN',
          reason: '交付范围不足，页面缺失、空壳或引用不明确',
        };
      }
      return { role, uses, definition: definitions[0] };
    });
  index.styles = styleEvidence(index, loaded);
  return index;

  function link(file, line, specifier) {
    const target = specifier.startsWith('/')
      ? posix.normalize(specifier.slice(1))
      : posix.join(posix.dirname(file), specifier);
    const entry = { file, line, specifier };
    index.imports.push(entry);
    if (
      target.startsWith('../') ||
      target === '..' ||
      /[:\\]/.test(specifier) ||
      specifier.startsWith('//')
    ) {
      index.gaps.push({ file, line, reason: '越界或外部引用 ' + specifier });
    } else if (!files.has(target)) {
      index.gaps.push({ file, line, reason: '缺少引用目标 ' + specifier });
    } else entry.target = target;
  }

  function readEntry(node) {
    if (node.name === 'script' || node.name === 'link') {
      const attrs = Object.fromEntries(node.attrs.map(({ name, value }) => [name, value]));
      const line = node.sourceSpan.start.line + 1;
      if (node.name === 'script' && attrs.src) link('index.html', line, attrs.src);
      else if (node.name === 'script')
        index.gaps.push({ file: 'index.html', line, reason: '未分析内联脚本' });
      else if (attrs.rel === 'stylesheet' && attrs.href) link('index.html', line, attrs.href);
    }
    node.children?.forEach(readEntry);
  }

  function readCSS(node, file, conditions = []) {
    const line = node.source.start.line;
    if (node.type === 'css-atrule') {
      const params = node.raws.params ?? '';
      if (node.name === 'import') {
        const specifier = params.match(/^(?:url\(\s*)?["']?([^"'\s)]+)/i)?.[1];
        if (specifier) link(file, line, specifier);
        else index.gaps.push({ file, line, reason: '无法解析 CSS 导入' });
      } else conditions = [...conditions, '@' + node.name + ' ' + params];
    }
    if (node.type === 'css-rule') {
      const selector = node.raws.selector;
      // 用各分支首个类定位候选消费方，保留完整选择器供复核组合条件。
      const names = (node.selector.nodes ?? []).flatMap((branch) => {
        const anchor = branch.nodes?.find((part) => part.type === 'selector-class');
        return anchor ? [anchor.value] : [];
      });
      index.selectors.push({ file, line, selector, conditions, names: [...new Set(names)] });
      if (!node.selector.nodes)
        index.gaps.push({ file, line, reason: '无法解析选择器 ' + selector });
    }
    if (node.type === 'css-decl') {
      if (node.prop.startsWith('--'))
        index.variables.push({ file, line, name: node.prop, kind: 'definition' });
      for (const [, name] of (node.raws.value ?? '').matchAll(/var\(\s*(--[\w-]+)/g)) {
        index.variables.push({ file, line, name, kind: 'reference' });
      }
    }
    for (const child of node.nodes ?? []) readCSS(child, file, conditions);
  }
}

function contains(definition, site) {
  return (
    site.file === definition.file && definition.line <= site.line && site.line <= definition.endLine
  );
}

function registeredPage(index, ref, loaded) {
  if (ref.property !== 'Page') return false;
  return index.definitions.some(
    (table) =>
      contains(table, ref) &&
      index.references.some(
        (read) =>
          loaded.has(read.file) &&
          read.definition.file === table.file &&
          read.definition.line === table.line &&
          read.definition.name === table.name &&
          index.references.some(
            (view) => view.file === read.file && view.kind === 'jsx' && view.name === ref.property,
          ),
      ),
  );
}

function reachable(entries, edges) {
  const seen = new Set(entries);
  for (const file of seen) {
    for (const edge of edges) {
      if (edge.file === file && edge.target) seen.add(edge.target);
    }
  }
  return seen;
}

function styleEvidence(index, loaded) {
  const links = index.imports.filter((i) => i.target?.endsWith('.css'));
  const views = index.definitions.filter((d) => d.kind !== 'type');
  const pageViews = index.pages
    .filter((page) => page.definition)
    .map((page) => {
      const components = new Set([page.definition]);
      for (const parent of components) {
        for (const ref of index.references) {
          if (ref.kind !== 'jsx' || !contains(parent, ref)) continue;
          const child = views.find(
            (view) =>
              view.file === ref.definition.file &&
              view.line === ref.definition.line &&
              view.name === ref.definition.name,
          );
          if (child) components.add(child);
        }
      }
      return { role: page.role, components: [...components] };
    });
  const styles = new Map();
  for (const { file, line, names } of index.selectors) {
    for (const name of names) {
      const key = file + ':' + name;
      if (!styles.has(key)) {
        const consumers = index.classes.filter(
          (use) =>
            use.name === name &&
            loaded.has(use.file) &&
            (file.endsWith('.module.css') ? use.module === file : !use.module),
        );
        const imports = links.filter(
          (i) =>
            !i.file.endsWith('.css') &&
            loaded.has(i.file) &&
            reachable([i.target], links).has(file),
        );
        const owners = pageViews
          .filter(({ components }) =>
            consumers.some((use) => components.some((view) => contains(view, use))),
          )
          .map((page) => page.role);
        const otherConsumers = consumers.filter(
          (use) =>
            !pageViews.some(({ components }) => components.some((view) => contains(view, use))),
        );
        let scope = '未定位';
        if (imports.length && consumers.length) {
          const local = imports.every((i) =>
            index.pages.some((p) => p.definition?.file === i.file),
          );
          scope = local ? '页面引入' : '全局引入';
        }
        styles.set(key, {
          file,
          name,
          lines: [],
          imports,
          consumers,
          owners,
          otherConsumers,
          scope,
        });
      }
      styles.get(key).lines.push(line);
    }
  }
  return [...styles.values()];
}
