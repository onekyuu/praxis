import { posix } from 'node:path';
import { nextConfig, pageExtensions } from './next.mjs';

const root = '/project/';
export const script = /\.[cm]?[jt]sx?$/i;

export function indexScripts(ts, files, options = {}) {
  const index = {
    files: [],
    imports: [],
    definitions: [],
    references: [],
    operations: [],
    classes: [],
    gaps: [],
    exports: [],
  };
  const names = [...files.keys()].filter((file) => script.test(file)).sort();
  if (!names.length) return index;
  const { program, host, settings } = project(ts, files, names, index.gaps);
  const checker = program.getTypeChecker();
  const loaders = new Map();

  for (const file of names) {
    const source = program.getSourceFile(root + file);
    if (!source) {
      const reason = 'TypeScript 未识别脚本类型';
      index.files.push({ file, status: 'unknown', reason });
      index.gaps.push({ file, line: 1, reason });
      continue;
    }
    const diagnostics = program.getSyntacticDiagnostics(source);
    if (diagnostics.length) {
      for (const diagnostic of diagnostics) {
        index.gaps.push({
          file,
          line: lineAt(source, diagnostic.start),
          reason: message(ts, diagnostic),
        });
      }
      index.files.push({ file, status: 'unknown', reason: message(ts, diagnostics[0]) });
      continue;
    }
    index.files.push({ file, status: 'parsed' });
    if (nextConfig.test(file)) index.pageExtensions = pageExtensions(ts, source);
    else if (source.commonJsModuleIndicator) {
      index.gaps.push({
        ...location(source.commonJsModuleIndicator),
        reason: 'CommonJS 导出协议需要另行核实',
      });
    }
    for (const statement of source.statements) {
      for (const binding of exportBindings(ts, statement)) {
        const entry = { ...location(binding.node), name: binding.name };
        if (entry.name === 'default') {
          let symbol = checker.getSymbolAtLocation(source)?.exports?.get('default');
          if (symbol?.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
          const target = symbol?.valueDeclaration;
          if (target)
            entry.definition = { ...location(target), name: target.name?.text ?? 'default' };
        }
        if (
          ts.isExportDeclaration(statement) &&
          statement.moduleSpecifier &&
          !checker.getSymbolAtLocation(statement.moduleSpecifier)
        ) {
          entry.status = 'UNKNOWN';
          entry.reason = '无法定位转出的模块';
        } else if (ts.isExportSpecifier(binding.node)) {
          const symbol = checker.getSymbolAtLocation(binding.node.name);
          if (!symbol || !checker.getAliasedSymbol(symbol).declarations) {
            entry.status = 'UNKNOWN';
            entry.reason = '无法定位转出的绑定';
          }
        }
        index.exports.push(entry);
      }
      visit(statement);
    }
  }
  for (const entry of index.exports) {
    if (!entry.status) Object.assign(entry, exportDecision(entry, loaders, options));
  }
  return index;

  function recordImport(node, literal) {
    const site = location(node);
    if (!literal || !ts.isStringLiteralLike(literal)) {
      index.gaps.push({ ...site, reason: '动态模块路径无法静态解析' });
      return;
    }
    const specifier = literal.text;
    const entry = { ...site, specifier };
    index.imports.push(entry);
    const clause = node.importClause;
    const bindings = clause?.namedBindings?.elements ?? node.exportClause?.elements;
    if (
      clause?.isTypeOnly ||
      node.isTypeOnly ||
      (!clause?.name && bindings?.length && bindings.every((binding) => binding.isTypeOnly))
    ) {
      entry.typeOnly = true;
    }
    const from = node.getSourceFile().fileName;
    const relative = specifier.startsWith('.');
    const path = posix.resolve(posix.dirname(from), specifier);
    if (
      (relative && !path.startsWith(root)) ||
      posix.isAbsolute(specifier) ||
      specifier.includes('\\')
    ) {
      index.gaps.push({ ...site, reason: '模块路径越界 ' + specifier });
      return;
    }
    const resolved = ts.resolveModuleName(specifier, from, settings, host).resolvedModule;
    if (resolved) entry.target = resolved.resolvedFileName.slice(root.length);
    else if (relative && host.fileExists(path)) entry.target = path.slice(root.length);
    else if (relative || /^(?:@|~)\/|^#/.test(specifier)) {
      index.gaps.push({ ...site, reason: '找不到项目内模块 ' + specifier });
    } else entry.reason = '包或宿主导入，未加载外部依赖';
    if (entry.target && ts.isImportCall(node) && isReactLoader(ts, checker, node)) {
      loaders.set(entry.target, 'React.lazy 读取默认导出，见 ' + site.file + ':' + site.line);
    }
  }

  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) recordImport(node, node.moduleSpecifier);
      return;
    }
    if (ts.isJsxClosingElement(node)) return;
    const operation = csvOperation(ts, checker, node);
    if (operation) index.operations.push({ ...location(node), ...operation });
    if (ts.isImportCall(node) || ts.isRequireCall(node)) recordImport(node, node.arguments[0]);
    if (ts.isExportAssignment(node) && node.isExportEquals) {
      index.gaps.push({ ...location(node), reason: 'CommonJS 导出协议需要另行核实' });
    }
    if (ts.isJsxAttribute(node) && node.name.text === 'className' && node.initializer) {
      recordClasses(ts, checker, node.initializer, index);
    }
    const kind = declarationKind(ts, node);
    if (kind && (!node.name || ts.isIdentifier(node.name))) {
      const definition = {
        ...location(node),
        name: node.name?.text ?? 'default',
        kind,
        endLine: endLine(node),
      };
      if (hasView(ts, node)) definition.hasView = true;
      index.definitions.push(definition);
    }
    if (
      ts.isIdentifier(node) &&
      (!ts.isDeclarationName(node) || ts.isShorthandPropertyAssignment(node.parent))
    ) {
      const ref = reference(ts, checker, node, index.gaps);
      if (ref) index.references.push(ref);
    }
    ts.forEachChild(node, visit);
  }
}

function project(ts, files, names, gaps) {
  const file = 'tsconfig.json';
  const { config, error } = ts.parseConfigFileTextToJson(file, files.get(file) ?? '{}');
  const { options, errors } = ts.convertCompilerOptionsFromJson(
    config?.compilerOptions ?? {},
    root,
  );
  for (const diagnostic of error ? [error] : errors) {
    gaps.push({ file, line: 1, reason: message(ts, diagnostic) });
  }
  if (config?.extends) gaps.push({ file, line: 1, reason: '未解析继承的配置' });
  const settings = {
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.Preserve,
    ...options,
    noLib: true,
    types: [],
    noEmit: true,
    allowJs: true,
  };
  // 宿主只认识冻结清单，不从工作区补齐缺失的导入、插件或类型包。
  function readFile(path) {
    if (path.startsWith(root)) return files.get(path.slice(root.length));
  }
  const host = {
    getCurrentDirectory: () => root,
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getDefaultLibFileName: () => 'lib.d.ts',
    getNewLine: () => '\n',
    readFile,
    fileExists: (path) => readFile(path) !== undefined,
    getSourceFile(path, version) {
      const text = readFile(path);
      if (text !== undefined) return ts.createSourceFile(path, text, version, true);
    },
  };
  const program = ts.createProgram(
    names.map((file) => root + file),
    settings,
    host,
  );
  return { program, host, settings };
}

function message(ts, diagnostic) {
  return ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
}

function lineAt(source, position) {
  return source.getLineAndCharacterOfPosition(position).line + 1;
}

function location(node) {
  const source = node.getSourceFile();
  return { file: source.fileName.slice(root.length), line: lineAt(source, node.getStart()) };
}

function endLine(node) {
  return lineAt(node.getSourceFile(), node.getEnd());
}

function declarationKind(ts, node) {
  if (
    ts.isExportAssignment(node) &&
    !node.isExportEquals &&
    (ts.isArrowFunction(node.expression) || ts.isFunctionExpression(node.expression))
  )
    return 'function';
  if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)) return 'function';
  if (ts.isVariableDeclaration(node)) return 'variable';
  if (ts.isClassDeclaration(node)) return 'class';
  if (ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return 'type';
}

function hasView(ts, node) {
  let fn = node;
  if (ts.isVariableDeclaration(node)) fn = node.initializer;
  if (ts.isExportAssignment(node)) fn = node.expression;
  if (ts.isClassDeclaration(node))
    fn = node.members.find((member) => member.name?.text === 'render');
  if (!fn?.body) return false;
  if (!ts.isBlock(fn.body)) return content(fn.body);
  return ts.forEachReturnStatement(
    fn.body,
    (statement) => statement.expression && content(statement.expression),
  );

  function content(child) {
    if (ts.isJsxText(child)) return !!child.text.trim();
    if (ts.isJsxExpression(child))
      return !!child.expression && child.expression.kind !== ts.SyntaxKind.NullKeyword;
    if (ts.isJsxOpeningLikeElement(child))
      return !ts.isIdentifier(child.tagName) || !ts.isIntrinsicJsxName(child.tagName.text);
    if (!ts.isFunctionLike(child)) return ts.forEachChild(child, content);
  }
}

function reference(ts, checker, node, gaps) {
  // 类型查询中的 typeof 不会加载值，运行时 typeof 表达式仍须核实绑定。
  if (ts.findAncestor(node, ts.isTypeQueryNode)) return;
  let symbol = ts.isShorthandPropertyAssignment(node.parent)
    ? checker.getShorthandAssignmentValueSymbol(node.parent)
    : checker.getSymbolAtLocation(node);
  if (symbol?.flags & ts.SymbolFlags.Alias) {
    const binding = symbol.declarations?.[0];
    if (binding && ts.isTypeOnlyImportOrExportDeclaration(binding) && !ts.isPartOfTypeNode(node)) {
      gaps.push({ ...location(node), reason: '仅类型导入不能作为运行时绑定 ' + node.text });
      return;
    }
    symbol = checker.getAliasedSymbol(symbol);
    const specifier =
      binding && ts.findAncestor(binding, ts.isImportDeclaration)?.moduleSpecifier.text;
    if (!symbol.declarations && specifier?.startsWith('.') && !specifier.endsWith('.module.css')) {
      gaps.push({ ...location(node), reason: '无法定位导入绑定 ' + node.text });
    }
  }
  const declared = symbol?.valueDeclaration ?? symbol?.declarations?.[0];
  if (
    !declared ||
    !declarationKind(ts, declared) ||
    declared.getSourceFile().parseDiagnostics.length
  )
    return;
  const definition = { ...location(declared), name: declared.name?.text ?? 'default' };
  const expr =
    ts.isPropertyAccessExpression(node.parent) && node.parent.name === node ? node.parent : node;
  const site = { ...location(expr), name: expr.getText(), definition };
  const parent = expr.parent;
  if (ts.isJsxExpression(parent) && ts.isJsxAttribute(parent.parent)) {
    site.attribute = parent.parent.name.text;
  }
  if (
    (ts.isPropertyAssignment(parent) && parent.initializer === expr) ||
    ts.isShorthandPropertyAssignment(parent)
  )
    site.property = parent.name.text ?? parent.name.getText();
  if (ts.isCallExpression(parent) && parent.expression === expr) {
    const columns = columnArguments(ts, checker, parent.arguments);
    if (columns) site.columns = columns;
    return {
      ...site,
      kind: 'call',
      endLine: endLine(parent),
      args: parent.arguments.map((arg) => arg.getText()),
    };
  }
  const jsx = ts.isJsxOpeningLikeElement(parent) && parent.tagName === expr;
  return { ...site, kind: jsx ? 'jsx' : 'reference' };
}

function csvOperation(ts, checker, node) {
  function linkAction(expression, operation) {
    const link = checker.getSymbolAtLocation(expression)?.valueDeclaration;
    if (link && ts.isVariableDeclaration(link))
      return { operation, link: { ...location(link), name: link.name.getText() } };
  }
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isPropertyAccessExpression(node.left) &&
    node.left.name.text === 'download'
  )
    return linkAction(node.left.expression, '下载文件名');
  if (ts.isNewExpression(node) && node.expression.getText() === 'Blob') {
    const options = node.arguments?.[1];
    if (
      options &&
      ts.isObjectLiteralExpression(options) &&
      options.properties.some(
        (p) => p.name?.text === 'type' && /^text\/csv(?:;|$)/i.test(p.initializer?.text),
      )
    )
      return { operation: 'CSV Blob' };
  }
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
  const method = node.expression.name.text;
  const [first, second] = node.arguments;
  if (method === 'click') return linkAction(node.expression.expression, 'click 调用');
  if (method === 'join' && first?.text === ',') return { operation: '列分隔' };
  if (method === 'replaceAll' && first?.text === '"' && second?.text === '""')
    return { operation: '双引号转义' };
}

function columnArguments(ts, checker, args) {
  let [, headings, rows] = args;
  if (!headings) return;
  if (!rows && ts.isArrayLiteralExpression(headings)) {
    const [header, spread] = headings.elements;
    if (!spread || !ts.isSpreadElement(spread)) return;
    headings = header;
    rows = spread.expression;
  }
  if (!rows || !ts.isCallExpression(rows) || rows.expression.name?.text !== 'map') return;
  if (ts.isIdentifier(headings))
    headings = checker.getSymbolAtLocation(headings)?.valueDeclaration?.initializer;
  if (
    !headings ||
    !ts.isArrayLiteralExpression(headings) ||
    !headings.elements.length ||
    !headings.elements.every(ts.isStringLiteralLike)
  )
    return;
  return {
    header: location(headings),
    labels: headings.elements.map((item) => item.text),
    rows: { ...location(rows), endLine: endLine(rows) },
  };
}

function exportBindings(ts, statement) {
  const binding = (name, node = statement) => ({ name, node });
  if (ts.isExportAssignment(statement)) return statement.isExportEquals ? [] : [binding('default')];
  if (ts.isExportDeclaration(statement)) {
    const clause = statement.exportClause;
    if (!clause) return [binding('*')];
    if (ts.isNamespaceExport(clause)) return [binding(clause.name.text)];
    return clause.elements.map((element) => binding(element.name.text, element));
  }
  const flags = ts.getCombinedModifierFlags(statement);
  if (!(flags & ts.ModifierFlags.Export)) return [];
  if (flags & ts.ModifierFlags.Default) return [binding('default')];
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.map((declaration) =>
      binding(declaration.name.getText(), declaration),
    );
  }
  return statement.name ? [binding(statement.name.getText())] : [];
}

function isReactLoader(ts, checker, node) {
  const callback = node.parent;
  if (
    !ts.isArrowFunction(callback) ||
    callback.body !== node ||
    !ts.isCallExpression(callback.parent) ||
    callback.parent.arguments[0] !== callback
  )
    return false;
  const callee = callback.parent.expression;
  const member = ts.isPropertyAccessExpression(callee);
  const binding = checker.getSymbolAtLocation(member ? callee.expression : callee)
    ?.declarations?.[0];
  if (!binding || ts.isTypeOnlyImportOrExportDeclaration(binding)) return false;
  if (member) {
    if (
      callee.name.text !== 'lazy' ||
      !(ts.isNamespaceImport(binding) || ts.isImportClause(binding))
    )
      return false;
  } else if (
    !ts.isImportSpecifier(binding) ||
    (binding.propertyName ?? binding.name).text !== 'lazy'
  )
    return false;
  return ts.findAncestor(binding, ts.isImportDeclaration)?.moduleSpecifier.text === 'react';
}

function exportDecision(entry, loaders, options) {
  if (entry.name !== 'default') return { status: 'PASS', reason: '模块使用命名导出' };
  const reason = loaders.get(entry.file) ?? options.defaultExports?.[entry.file];
  if (typeof reason === 'string' && reason.trim()) return { status: 'EXEMPT', reason };
  if (options.ordinaryModules === true)
    return { status: 'FAIL', reason: '冻结的普通模块使用默认导出' };
  return { status: 'UNKNOWN', reason: '缺少入口、加载协议或既有导出约定的依据' };
}

function recordClasses(ts, checker, initializer, index) {
  const node = ts.isJsxExpression(initializer) ? initializer.expression : initializer;
  const site = location(initializer);
  const names = new Set();
  let dynamic = false;
  for (const value of variants(node)) {
    for (const name of value.split(/\s+/)) {
      if (name.includes('\0')) dynamic = true;
      else if (name) names.add(name);
    }
  }
  for (const name of names) index.classes.push({ ...site, name });
  if (dynamic) index.gaps.push({ ...site, reason: '动态 className 有未解析部分' });

  function variants(expr, wholeToken = true) {
    if (!expr) return ['\0'];
    if (ts.isStringLiteralLike(expr)) return [expr.text];
    if (ts.isParenthesizedExpression(expr)) return variants(expr.expression, wholeToken);
    if (ts.isIdentifier(expr) && expr.text === 'undefined') return [''];
    if (ts.isConditionalExpression(expr))
      return [...variants(expr.whenTrue, wholeToken), ...variants(expr.whenFalse, wholeToken)];
    if (wholeToken && (ts.isPropertyAccessExpression(expr) || ts.isElementAccessExpression(expr))) {
      const declaration = checker.getSymbolAtLocation(expr.expression)?.declarations?.[0];
      if (!declaration || !ts.isImportClause(declaration) || declaration.isTypeOnly) return ['\0'];
      const specifier = declaration.parent.moduleSpecifier.text;
      const module = index.imports.find(
        (item) => item.file === site.file && item.specifier === specifier,
      )?.target;
      const key = expr.name ?? expr.argumentExpression;
      if (module?.endsWith('.module.css') && (expr.name || ts.isStringLiteralLike(key))) {
        index.classes.push({ ...site, name: key.text, module });
        return [''];
      }
    }
    if (!ts.isTemplateExpression(expr)) return ['\0'];
    let values = [expr.head.text];
    for (const span of expr.templateSpans) {
      // CSS Modules 生成的名称在拼接前后缀后不再匹配原选择器。
      const separate =
        wholeToken &&
        values.every((v) => !v || /\s$/.test(v)) &&
        (/^\s/.test(span.literal.text) ||
          (!span.literal.text && span.literal.kind === ts.SyntaxKind.TemplateTail));
      const parts = variants(span.expression, separate);
      // 防止多个独立的条件插值导致组合数指数增长。
      if (values.length * parts.length > 64) return ['\0'];
      values = values.flatMap((value) => parts.map((part) => value + part + span.literal.text));
    }
    return values;
  }
}
