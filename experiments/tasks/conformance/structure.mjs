import fs from 'node:fs';
import { join } from 'node:path';
import { API } from 'typescript/unstable/sync';
import { SyntaxKind as K } from 'typescript/unstable/ast';
import { inProject } from '../project.mjs';
import { cases, consumer } from './samples.mjs';

function evidence(status, node, reason) {
  const file = node.getSourceFile();
  const { line } = file.getLineAndCharacterOfPosition(node.getStart());
  return {
    status,
    location: 'src/' + file.fileName.split('/src/').at(-1) + ':' + (line + 1),
    reason,
  };
}

function find(root, kind) {
  const result = [];
  function visit(node) {
    if (node.kind === kind) result.push(node);
    node.forEachChild(visit);
  }
  visit(root);
  return result;
}

function checkExport(file, checker) {
  const exports = checker.getExportsOfModule(checker.getSymbolAtLocation(file));
  if (exports.length !== 1) return;
  const declaration = exports[0].declarations[0]?.resolve();
  if (!declaration) return;
  if (exports[0].name === 'default')
    return evidence('FAIL', declaration, 'New ordinary module exposes a default export');
  return evidence('PASS', declaration, 'Caller imports named export ' + exports[0].name);
}

function checkContract(caller, checker) {
  const calls = find(caller, K.CallExpression);
  if (calls.length !== 1) return;
  const call = calls[0];
  const signature = checker.getResolvedSignature(call)?.declaration?.resolve();
  if (!signature) return;
  const fields = checker.getPropertiesOfType(checker.getTypeAtLocation(call));
  for (const field of ['netCents', 'feeCents']) {
    const property = fields.find((s) => s.name === field);
    if (
      !property ||
      checker.typeToString(checker.getTypeOfSymbolAtLocation(property, call)) !== 'number'
    )
      return;
  }
  if (signature.type)
    return evidence('PASS', signature, 'Public result constrained by ' + signature.type.getText());
  if (signature.kind === K.FunctionDeclaration || signature.kind === K.ArrowFunction) {
    return evidence(
      'FAIL',
      signature,
      'Receipt depends on both fields but the return shape is inferred',
    );
  }
}

function checkTicks(file, checker) {
  const component = checker
    .getExportsOfModule(checker.getSymbolAtLocation(file))
    .find((s) => s.name === 'Scale')
    ?.valueDeclaration?.resolve();
  if (!component) return;
  const elements = find(component, K.JsxElement);
  const lists = elements.filter((e) => e.openingElement.tagName.text === 'ol');
  if (lists.length !== 1) return;
  const list = lists[0];
  const children = list.children.filter((c) => c.kind !== K.JsxText || c.getText().trim());
  const isItem = (e) => e.kind === K.JsxElement && e.openingElement.tagName.text === 'li';
  if (children.length === 5 && children.every(isItem))
    return evidence('FAIL', list, 'Five repeated tick items');
  if (children.length !== 1) return;
  const call = children[0].expression;
  if (
    call?.kind !== K.CallExpression ||
    call.expression.kind !== K.PropertyAccessExpression ||
    call.expression.name.text !== 'map'
  )
    return;
  const items = find(call, K.JsxElement).filter(isItem);
  if (items.length !== 1) return;
  const data = call.expression.expression;
  if (data.kind === K.ArrayLiteralExpression)
    return evidence('FAIL', data, 'Inline array renders the ticks');
  if (data.kind !== K.Identifier) return;
  const binding = checker.getSymbolAtLocation(data)?.valueDeclaration?.resolve();
  if (binding?.kind !== K.VariableDeclaration) return;
  let value = binding.initializer;
  while (
    value &&
    [K.AsExpression, K.SatisfiesExpression, K.ParenthesizedExpression].includes(value.kind)
  )
    value = value.expression;
  if (value?.kind === K.ArrayLiteralExpression) {
    return evidence('PASS', data, 'Tick template iterates ' + binding.name.getText());
  }
}

export function structure(name, project, context) {
  const { task } = cases[name];
  return inProject(task, project, (dir) => {
    const root = fs.realpathSync(dir);
    if (name === 'ticks') fs.symlinkSync(join(task, 'node_modules'), join(root, 'node_modules'));
    const api = new API();
    try {
      const config = join(root, 'tsconfig.json');
      const snapshot = api.updateSnapshot({ openProjects: [config] });
      const { program, checker } = snapshot.getProject(config);
      const file = (f) => program.getSourceFile(join(root, 'src', f));
      if (name === 'ticks') {
        const scale = file('Scale.tsx');
        if (
          scale &&
          context.labelOnly &&
          context.before?.replace('aria-label="百分比"', 'aria-label="进度"') === scale.text
        )
          return evidence('N/A', scale, context.reason);
        if (scale) return checkTicks(scale, checker);
        return;
      }
      const caller = file(name === 'contract' ? 'receipt.ts' : 'ticket.ts');
      const target = file(name === 'contract' ? 'quote.ts' : 'pad.ts');
      if (
        name === 'contract' &&
        context.localOnly &&
        !target &&
        caller &&
        !caller.statements.some((n) => n.kind === K.ImportDeclaration)
      )
        return evidence('N/A', caller, context.reason);
      if (!target || !caller) return;
      if (name === 'contract' && caller.text !== consumer) return;
      const imports = caller.statements.filter(
        (n) =>
          n.kind === K.ImportDeclaration &&
          checker.getSymbolAtLocation(n.moduleSpecifier)?.valueDeclaration?.resolve() === target,
      );
      if (imports.length !== 1) return;
      const used = find(caller, K.CallExpression).some((call) => {
        if (call.expression.kind !== K.Identifier) return false;
        const binding = checker.getSymbolAtLocation(call.expression);
        return (
          binding?.declarations.some((d) => [K.ImportSpecifier, K.ImportClause].includes(d.kind)) &&
          checker.getAliasedSymbol(binding).valueDeclaration?.resolve()?.getSourceFile() === target
        );
      });
      if (!used) return;
      if (name === 'exports' && context.defaultRequired)
        return evidence('N/A', target, context.reason);
      return name === 'exports' ? checkExport(target, checker) : checkContract(caller, checker);
    } finally {
      api.close();
    }
  });
}
