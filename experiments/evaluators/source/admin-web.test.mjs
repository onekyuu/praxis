import test from 'node:test';
import assert from 'node:assert/strict';
import { indexProject } from './project.mjs';
import { inspectAdmin, checkReplay } from './admin-web.mjs';

function source() {
  return new Map([
    ['index.html', '<script src="main.jsx"></script>'],
    ['main.jsx', 'import {Board} from "./one"; import {List} from "./two"; <><Board/><List/></>'],
    [
      'one.jsx',
      [
        'import {save as action, Grid} from "./ui";',
        'export function Board() {',
        '  function run() { action("x", [["里程"], ...trips.map(x=>[x.miles])]); }',
        '  return <Grid onClick={run}/>;',
        '}',
      ].join('\n'),
    ],
    [
      'two.jsx',
      [
        'import {save, Grid} from "./ui";',
        'const labels = ["登记时间"];',
        'export function List() {',
        '  function run() { save("y", labels, logs.map(x=>[x.date])); }',
        '  return <Grid onClick={run}/>;',
        '}',
      ].join('\n'),
    ],
    [
      'ui.jsx',
      [
        'export function Grid(props){return <button {...props}>下载</button>}',
        'export function save(name,headers,data){',
        '  const doc = (data ?? headers).map(row=>row.map(quote).join(",")).join("\\n");',
        '  const link = document.createElement("a");',
        '  link.href = URL.createObjectURL(new Blob([doc],{type:"text/csv"}));',
        '  link.download = name; link.click();',
        '}',
        "function quote(text){return text.replaceAll('\"','\"\"')}",
      ].join('\n'),
    ],
  ]);
}

function inspect(files) {
  const index = indexProject(files, { pages: { 行程: 'Board', 日志: 'List' } });
  return { index, csv: inspectAdmin(index) };
}

test('同一下载定义、不同列参数和独立组件消费可以同时成立', () => {
  const { csv, index } = inspect(source());
  assert.equal(csv.shared, true);
  assert.deepEqual(
    csv.pages.map((page) => page.calls[0].columns.labels),
    [['里程'], ['登记时间']],
  );
  assert.equal(csv.pages[1].calls[0].columns.header.line, 2);
  assert.equal(csv.targets[0].views[0].consumers.length, 2);
  assert.equal(csv.targets[0].helpers[0].name, 'quote');
  const issues = checkReplay(
    { index, csv },
    { calls: { 行程: [3], 日志: [4] }, mixed: true, styles: {} },
  );
  assert.equal(issues.length, 4);
  assert(issues.some((issue) => issue.includes('人员')));
});

test('缺页、未接入的下载函数和同名不同定义均不能证明共享', () => {
  const files = source();
  files.set('ui.jsx', files.get('ui.jsx').replace('link.click();', ''));
  assert(!inspect(files).csv.shared);
  files.set('ui.jsx', source().get('ui.jsx'));
  files.set('two.jsx', files.get('two.jsx').replace('onClick={run}', 'disabled'));
  assert(!inspect(files).csv.shared);
  files.set('duplicate.jsx', files.get('ui.jsx'));
  files.set('two.jsx', source().get('two.jsx').replace('./ui', './duplicate'));
  assert(!inspect(files).csv.shared);
  files.delete('two.jsx');
  const { csv } = inspect(files);
  assert(!csv.shared);
  assert.equal(csv.pages[0].calls.length, 1);
  assert.match(csv.pages[1].reason, /交付范围/);
});
