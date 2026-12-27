import assert from 'node:assert/strict';
import test from 'node:test';
import { compiler } from './snapshot.mjs';
import { indexScripts } from './scripts.mjs';

const ts = compiler();

test('类型查询不作为运行时消费，运行时 typeof 仍拒绝仅类型绑定', () => {
  const files = new Map([
    ['data.ts', 'export const rows = [{ key: 1 }];'],
    ['types.ts', 'import type { rows } from "./data"; type Row = (typeof rows)[number];'],
    ['use.ts', 'import type { rows } from "./data"; if (typeof rows === "object") void 0;'],
  ]);
  const index = indexScripts(ts, files);
  assert.deepEqual(
    index.gaps.map((gap) => gap.file),
    ['use.ts'],
  );
  assert(
    !index.references.some((ref) => ref.file === 'types.ts' && ref.definition.file === 'data.ts'),
  );
});

test('同名局部函数、别名转出、组件注册与实际引用分别定位', () => {
  const files = new Map([
    ['lib/receipt.ts', 'export function encode(lines: string[]) { return lines.join(","); }'],
    ['barrel.js', 'export { encode as print } from "./lib/receipt";'],
    ['Card.jsx', 'export const Card = () => <b className="receipt"/>;'],
    ['routes.ts', 'import { Card } from "./Card";\nexport const pages = [{ Page: Card }];'],
    [
      'main.tsx',
      'import { print as issue } from "./barrel";\n' +
        'import * as UI from "./Card";\n' +
        'function demo(issue: any) { issue("shadowed"); }\n' +
        'issue(\n  ["price"]\n);\n' +
        'const view = <UI.Card></UI.Card>;',
    ],
  ]);
  const index = indexScripts(ts, files);
  assert.deepEqual(index.gaps, []);
  assert.equal(index.references.find((ref) => ref.file === 'routes.ts').property, 'Page');
  assert.equal(index.files.length, files.size);
  const calls = index.references.filter((ref) => ref.definition.file === 'lib/receipt.ts');
  assert.deepEqual(calls, [
    {
      file: 'main.tsx',
      line: 4,
      endLine: 6,
      name: 'issue',
      kind: 'call',
      args: ['["price"]'],
      definition: { file: 'lib/receipt.ts', line: 1, name: 'encode' },
    },
  ]);
  assert.deepEqual(
    index.references
      .filter((ref) => ref.definition.file === 'Card.jsx')
      .map(({ file, line, kind }) => [file, line, kind]),
    [
      ['main.tsx', 7, 'jsx'],
      ['routes.ts', 2, 'reference'],
    ],
  );
  assert.deepEqual(indexScripts(ts, new Map([...files].reverse())), index);
});

test('保留实质视图、匿名默认组件和空壳的区别，缺失绑定不算实际消费', () => {
  const index = indexScripts(
    ts,
    new Map([
      ['card.jsx', 'export default () => <strong>总额</strong>;'],
      [
        'panel.tsx',
        [
          'import Card from "./card";',
          'import { Missing } from "./card";',
          'function Empty() { return <></>; }',
          'const Unused = () => { const ignored = <Card/>; return null };',
          'function Panel() { return <div><Card/></div>; }',
          'function Blank() { return <div>  </div>; }',
          'const controls = { Card };',
          '<Missing/>;',
        ].join('\n'),
      ],
      ['public.ts', 'export * from "./absent";\nexport { loss } from "./card";'],
    ]),
  );
  assert.deepEqual(
    index.definitions.filter((item) => item.hasView).map((item) => item.name),
    ['default', 'Panel'],
  );
  assert.deepEqual(
    index.references.map((ref) => ref.definition.name),
    ['default', 'default', 'default'],
  );
  assert.match(index.gaps[0].reason, /Missing/);
  assert.deepEqual(
    index.exports.map((entry) => entry.status),
    ['UNKNOWN', 'UNKNOWN', 'UNKNOWN'],
  );
});

test('L05 按冻结约定和实际 React 加载器判断默认导出', () => {
  const files = new Map([
    ['regular.ts', 'const n = 1; export { n as default };'],
    ['plain.js', 'export const count = 1;'],
    ['plugin.js', 'export default {};'],
    ['screen.jsx', 'export default () => <div/>;'],
    ['entry.mjs', 'import { lazy as defer } from "react"; defer(() => import("./screen"));'],
  ]);
  const index = indexScripts(ts, files, {
    ordinaryModules: true,
    defaultExports: { 'plugin.js': '工具约定从默认导出读取配置' },
  });
  assert.deepEqual(
    index.exports.map(({ file, name, status }) => [file, name, status]),
    [
      ['plain.js', 'count', 'PASS'],
      ['plugin.js', 'default', 'EXEMPT'],
      ['regular.ts', 'default', 'FAIL'],
      ['screen.jsx', 'default', 'EXEMPT'],
    ],
  );
  assert.match(index.exports.at(-1).reason, /entry.mjs:1/);
  assert.equal(
    indexScripts(ts, files).exports.find((e) => e.file === 'regular.ts').status,
    'UNKNOWN',
  );
});

test('按配置解析路径，跟踪样式导入和静态类名，动态部分单列', () => {
  const index = indexScripts(
    ts,
    new Map([
      ['tsconfig.json', '{"compilerOptions":{"baseUrl":".","paths":{"~/*":["src/*"]}}}'],
      ['src/widget.ts', 'export function next() {}'],
      ['src/view.css', '.icon { display: block; }'],
      [
        'src/App.tsx',
        'import { next } from "~/widget";\n' +
          'import "./view.css";\n' +
          'next();\n' +
          '<div className={`bar${ok ? " bar-today" : ""}`} />;\n' +
          '<div className={`icon icon-${tone}`} />;',
      ],
    ]),
  );
  assert.deepEqual(
    index.imports.map((entry) => entry.target),
    ['src/widget.ts', 'src/view.css'],
  );
  assert.equal(index.references[0].definition.file, 'src/widget.ts');
  assert.deepEqual(
    index.classes.map(({ name }) => name),
    ['bar', 'bar-today', 'icon'],
  );
  assert.deepEqual(
    index.gaps.map(({ line }) => line),
    [5],
  );
});

test('缺件、越界和语法错误都能回查，动态路径不推断为缺失', () => {
  const index = indexScripts(
    ts,
    new Map([
      ['entry.js', 'import "./missing";\nimport(file);\nimport "../outside.js";'],
      ['bad.ts', 'export const value = ;'],
      ['outside.js', 'throw new Error("不得执行");'],
    ]),
  );
  assert.equal(index.files.find((entry) => entry.file === 'bad.ts').status, 'unknown');
  assert.deepEqual(index.exports, []);
  assert.deepEqual(
    index.gaps.map(({ file, line }) => [file, line]),
    [
      ['bad.ts', 1],
      ['entry.js', 1],
      ['entry.js', 2],
      ['entry.js', 3],
    ],
  );
  assert.ok(index.imports.every((entry) => !entry.target));
});

test('仅类型导入不会加载页面，未核实的 CommonJS 绑定保留断点', () => {
  const index = indexScripts(
    ts,
    new Map([
      ['entry.ts', 'import { type View } from "./view";'],
      ['view.ts', 'export interface View {}'],
      ['lib.cjs', 'module.exports = require("./view");'],
    ]),
  );
  assert.equal(index.imports[0].typeOnly, true);
  assert.equal(index.imports[1].target, 'view.ts');
  assert.ok(index.gaps.some((gap) => gap.file === 'lib.cjs' && /CommonJS/.test(gap.reason)));
});
