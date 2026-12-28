import assert from 'node:assert/strict';
import test from 'node:test';
import { indexProject } from './project.mjs';

const shell = ['index.html', '<script type="module" src="/app.jsx"></script>'];
const pages = { 行程: 'Trips', 日志: 'History' };

test('仅类型绑定在 JSX 中使用时，即使另一路已加载同一模块也不补足页面', () => {
  const index = indexProject(
    new Map([
      ['index.html', '<script src="/app.tsx"></script>'],
      ['app.tsx', 'import type {Trips} from "./trip"; import "./trip"; <Trips/>;'],
      ['trip.tsx', 'export function Trips(){return <b>行程</b>}'],
    ]),
    { pages },
  );
  assert.equal(index.pages.find((p) => p.role === '行程').status, 'UNKNOWN');
  assert(index.gaps.some((gap) => gap.reason.includes('仅类型导入')));
});

test('页面和共享组件按实际消费回查，复合选择器与同名无关类不串页', () => {
  const files = new Map([
    shell,
    [
      'app.jsx',
      'import {Trips} from "./x"; import {History} from "./y"; import "./base.css"; <div className="avatar"><Trips/><History/></div>',
    ],
    [
      'x.jsx',
      'import {Table} from "./table"; import "./x.css";\nexport function Trips(){return <div className="trip"><Table/></div>}',
    ],
    [
      'y.jsx',
      'import {Table} from "./table";\nexport function History(){return <div className="blue avatar"><Table/></div>}',
    ],
    ['table.jsx', 'export function Table(){return <p className="grid">value</p>}'],
    ['x.css', '@media print { .trip.blue {color:var(--ink)} }'],
    ['base.css', '@import "./theme.css"; .grid, .absent { display:grid } .avatar { color:black }'],
    ['theme.css', ':root { --ink:black }'],
    ['tests/test.mjs', 'throw new Error("禁止执行")'],
    ['notes.md', '# 背景'],
  ]);
  const index = indexProject(files, { pages });
  assert.deepEqual(index.files.map((record) => record.file).sort(), [...files.keys()].sort());
  assert.deepEqual(index.gaps, []);
  const style = (name) => index.styles.find((s) => s.name === name);
  assert.equal(style('trip').scope, '页面引入');
  assert.deepEqual(style('trip').owners, ['行程']);
  assert.deepEqual(style('grid').owners, ['行程', '日志']);
  assert.equal(style('grid').consumers[0].file, 'table.jsx');
  assert.equal(style('absent').scope, '未定位');
  assert.deepEqual(style('avatar').owners, ['日志']);
  assert.equal(style('avatar').otherConsumers[0].file, 'app.jsx');
  assert.deepEqual(
    index.variables.map((v) => v.name),
    ['--ink', '--ink'],
  );
  assert.equal(index.imports.find((i) => i.file === 'base.css').target, 'theme.css');
  assert.deepEqual(index.selectors[0].conditions, ['@media print']);
});

test('缺失、空壳、未使用路由、样式越界和语法断点都不能缩小检查范围', () => {
  const files = new Map([
    shell,
    [
      'app.jsx',
      'import {Trips} from "./x"; import {History} from "./y"; const unused = {Page:History}; <Trips/>',
    ],
    ['x.jsx', 'export function Trips(){return null}'],
    ['y.jsx', 'export function History(){return <h2>日志</h2>}'],
    ['orphan.css', '@import "../outside.css"; .orphan {color: red}'],
    ['bad.css', 'p { color: blue;'],
  ]);
  const index = indexProject(files, { pages });
  assert.equal(index.pages.length, 6);
  assert(index.pages.every((page) => page.status === 'UNKNOWN'));
  assert.equal(index.files.find((r) => r.file === 'bad.css').status, 'unknown');
  assert(index.gaps.some((gap) => gap.reason.includes('越界')));
  assert.equal(index.styles[0].scope, '未定位');
});
