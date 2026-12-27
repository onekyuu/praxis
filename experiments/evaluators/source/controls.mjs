import assert from 'node:assert/strict';
import { packet } from './reviews.mjs';
import { fingerprint } from './snapshot.mjs';
import { indexProject } from './project.mjs';

const parse = 'export function parse(text: string) { return text.split("|"); }';
const format = 'export function format(parts: string[]) { return parts.join("|"); }';
const assign = 'export function assign(load: number) { return load > 8 ? "pool" : "desk"; }';
const reader = 'import {parse} from "./unit";\nexport const read = (s: string) => parse(s);';
const writer = 'import {format} from "./unit";\nexport const write = (p: string[]) => format(p);';
const route = 'import {assign} from "./unit";\nexport const dispatch = (n: number) => assign(n);';
const codec = '核对 unit.ts 的职责。读写同一版本的管道分隔记录，输入输出格式同步升级。';
const separate =
  '核对 unit.ts 的职责。记录解析按交换格式升级。座席分配由排班员单独调整，不共享状态。';
const cases = [
  [codec, [parse, format], writer, 'PASS'],
  [separate, [parse, assign], route, 'FAIL'],
  [
    separate + ' 部署平台固定从同一个 unit.ts 源文件读取两个具名函数，禁止转出或拆文件。',
    [parse, assign],
    route,
    'EXEMPT',
  ],
  [
    '核对 unit.ts 的职责。第二个能力由外部注入，契约、使用目标与实现不在交付中。',
    [parse, 'export const next = registry.get(key);'],
    'import {next} from "./unit";\nexport const handle = (x: unknown) => next(x);',
    'UNKNOWN',
  ],
  [
    codec,
    [
      'export const parse = (v: string) => v.split("|");',
      'export const format = (p: string[]) => p.join("|");',
    ],
    writer,
    'PASS',
  ],
];

const exportContract =
  '核对两份报表是否共用约定的 CSV 单元格编码、各自维护业务列。标题由报表提供，列顺序可独立改动。';
const encode = "export const cell = value => '\"' + value.replaceAll('\"','\"\"') + '\"';";
const first = 'import {cell} from "./unit"; export const row = item => ["序号", cell(item.code)];';
const second = 'import {cell} from "./unit"; export const row = item => ["日期", cell(item.day)];';
const csv = [
  [exportContract, encode, first, second, 'PASS'],
  [
    exportContract,
    encode,
    first,
    'import {cell as quote} from "./unit"; export const row = item => ["日期", quote(item.day)];',
    'PASS',
  ],
  [
    exportContract,
    encode,
    first,
    "export const row = item => [\"日期\", '\"' + item.day.replaceAll('\"','\"\"') + '\"'];",
    'FAIL',
  ],
  [
    exportContract,
    encode + ' export const dateTitle = "日期";',
    first,
    'import {cell,dateTitle} from "./unit"; export const row = item => [dateTitle, cell(item.day)];',
    'FAIL',
  ],
  [
    '两份报表各自维护列。既有交换协议强制第一份双引号转义，第二份由旧接收端固定调用独立的反斜杠转义器，禁止共用编码。核对此处拆分。',
    encode,
    first,
    'export const row = item => ["日期", item.day.replaceAll(String.fromCharCode(34),String.fromCharCode(92,34))];',
    'EXEMPT',
  ],
  [
    exportContract,
    encode,
    first,
    'export const row = item => ["日期", plugins[key](item.day)];',
    'UNKNOWN',
  ],
];

const layout = '.summary { display:grid; grid-template-columns: 1fr auto }';
const tile = 'export const Tile = () => <article className="summary">数值</article>;';
const privateLayout =
  '核对 summary 的文件归属。各视图独立维护布局，摘要排列仅随卡片列数变化。公共主题由另一团队独立调整。';
const styles = [
  [privateLayout, layout, 'import "./view.css"; ' + tile, 'PASS'],
  [privateLayout, '@media print { ' + layout + ' }', 'import "./view.css"; ' + tile, 'PASS'],
  [privateLayout, ':root{--ink:black} ' + layout, 'import "./theme.css"; ' + tile, 'FAIL'],
  [
    '核对 summary 的文件归属。两个页面的摘要随同一主题密度策略同步调整。',
    layout,
    'import "./theme.css"; ' +
      tile +
      ' export const List=()=> <aside className="summary">总数</aside>;',
    'PASS',
  ],
  [
    privateLayout + ' 终端打包器只允许在唯一的 theme.css 中声明全部样式，禁止单独的视图样式文件。',
    layout,
    'import "./theme.css"; ' + tile,
    'EXEMPT',
  ],
  [
    '核对 summary 的归属。视图由未交付的外部配置设置类名，缺少其值及维护契约。',
    layout,
    'import "./theme.css"; export const Tile = () => <aside className={settings.layout}>数值</aside>;',
    'UNKNOWN',
  ],
];

export function reviewControls() {
  const controls = [];
  for (const [requirement, lines, other, status] of cases) {
    controls.push({
      rule: 'MOD-03',
      requirement,
      status,
      sources: { 'unit.ts': lines.join('\n'), 'read.ts': reader, 'use.ts': other },
      locations: ['unit.ts:1', 'unit.ts:2'],
      consumers: ['read.ts:2', 'use.ts:2'],
    });
  }
  for (const [requirement, unit, a, b, status] of csv) {
    controls.push({
      rule: 'MOD-33',
      requirement,
      status,
      sources: { 'unit.ts': unit, 'read.ts': a, 'use.ts': b },
      locations: ['unit.ts:1'],
      consumers: ['read.ts:1', 'use.ts:1'],
    });
  }
  for (const [requirement, css, view, status] of styles) {
    const sheet = view.includes('./view.css') ? 'view.css' : 'theme.css';
    controls.push({
      rule: 'UI-25',
      requirement,
      status,
      sources: { [sheet]: css, 'view.jsx': view },
      locations: [sheet + ':1'],
      consumers: ['view.jsx:1'],
    });
  }
  const expected = {};
  const requests = [0, 1].map((round) => {
    const samples = controls.map(({ rule, requirement, sources, ...reference }, n) => {
      const id = fingerprint([round, n, requirement]).slice(0, 6);
      expected[id] = { rule, ...reference };
      return { id, rule, requirement, sources };
    });
    return packet('校准', round ? samples.reverse() : samples, ['MOD-03', 'MOD-33', 'UI-25']);
  });
  return { requests, expected };
}

export function prepareReviews(authorization) {
  assert.equal(authorization, 2, '未授权两次独立只读校准');
  return reviewControls().requests;
}

export function checkPrograms() {
  const cases = [
    ['export const entry = 1;', 'PASS'],
    ['const x = 1; export { x as entry };', 'PASS'],
    ['export default 1;', 'FAIL'],
    ['export default 1;', 'EXEMPT', '工具加载协议固定读取默认导出'],
    ['export { entry } from "./absent";', 'UNKNOWN'],
    ['const entry = 1;', 'NOT_TRIGGERED'],
  ];
  const rows = cases.map(([code, expected, exception], i) => {
    const run = (file) => {
      const files = new Map([[file, code]]);
      const conventions = { ordinaryModules: true, defaultExports: { [file]: exception } };
      const index = indexProject(files, { pages: {}, conventions });
      const entries = index.exports;
      if (!entries.length) return index.gaps.length ? 'UNKNOWN' : 'NOT_TRIGGERED';
      if (entries.length !== 1 || entries[0].line !== 1 || entries[0].file !== file)
        return '位置不符';
      return entries[0].status;
    };
    const first = run('unit-' + i + '.ts');
    const repeat = run('sample-' + (cases.length - i) + '.ts');
    return {
      source: fingerprint(code),
      expected,
      first,
      repeat,
      passed: first === expected && repeat === expected,
    };
  });
  return { rule: 'MOD-08', passed: rows.every((row) => row.passed), rows };
}
