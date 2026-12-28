import assert from 'node:assert/strict';
import { indexProject } from '../../evaluators/source/project.mjs';
import { inspectAdmin } from '../../evaluators/source/admin-web.mjs';

const pages = {
  工作台: 'Dashboard',
  行程: 'Visits',
  人员: 'Staff',
  单位: 'Units',
  日志: 'Journal',
  推送: 'Notifications',
};

export function check(files) {
  const index = indexProject(files, { pages });
  assert.deepEqual(index.gaps, []);
  for (const page of index.pages) assert.equal(page.definition?.name, pages[page.role]);
  const staff = index.pages.find((page) => page.role === '人员').definition.file;
  const policies = [];
  for (const [editor, record] of [
    ['PersonEditor', 'person'],
    ['DepartmentEditor', 'unit'],
  ]) {
    const view = index.references.find(
      (ref) => ref.file === staff && ref.kind === 'jsx' && ref.definition.name === editor,
    );
    const source = files.get(view.definition.file);
    assert.equal(view.definition.file === staff, editor === 'DepartmentEditor');
    const policy = source.match(/const printable = (.+);/);
    assert(policy && policy[1].includes('Array.from(name).length <= 16'));
    policies.push(policy[1]);
    assert(files.get(staff).includes('key={' + record + '.id}'));
    assert(source.includes('useState(' + record));
    assert(source.includes('onSave(') && source.includes('setDraft(' + record));
  }
  assert.equal(policies[0], policies[1]);
  const calls = (name) =>
    index.references
      .filter((ref) => ref.kind === 'call' && ref.definition.name === name)
      .map((ref) => ref.file)
      .sort();
  assert.deepEqual(calls('headcount'), ['src/app/App.tsx', 'src/pages/units/Units.tsx']);
  assert.match(files.get('src/app/App.tsx'), /totals: change\.departments \? .* : current\.totals/);
  assert.match(files.get(staff), /people: desk.people.map/);
  assert.match(files.get('src/pages/dashboard/Dashboard.tsx'), /desk\.totals\[unit.id\]/);
  const notices = 'src/pages/notifications/Notifications.tsx';
  assert.deepEqual(calls('ownerName'), [notices, 'src/pages/visits/Visits.tsx']);
  assert(index.imports.some((item) => item.file === notices && item.target === 'src/channels.ts'));
  assert.match(files.get(notices), /prefixes: Record<string, string>/);
  assert.match(files.get(notices), /prefixes\[channel.id\]/);
  const csv = inspectAdmin(index);
  assert.equal(csv.targets.length, 1);
  assert.deepEqual(
    csv.targets[0].views.map((view) => view.definition.name),
    ['Results'],
  );
  assert.deepEqual(
    csv.pages.map((page) => page.calls.map((call) => call.columns.labels)),
    [[['时间', '目的地', '负责人']], [['序号', '动作', '对象']]],
  );
  // 此处按钮经过组件回调，现有索引的直接点击证据不完整。仅对本夹具复查传递关系。
  const results = csv.commonViews.find((view) => view.definition.name === 'Results');
  assert.match(files.get(results.definition.file), /onClick=\{\(\) => onExport\(items\)\}/);
  for (const {
    calls: [call],
  } of csv.pages) {
    assert.match(files.get(call.file), /onExport=\{\(items\) =>\s+downloadCsv\(/);
    assert.equal(call.columns.rows.file, call.file);
    assert.deepEqual(call.definition, {
      file: csv.targets[0].definition.file,
      line: csv.targets[0].definition.line,
      name: 'downloadCsv',
    });
  }
  for (const [name, owner, scope] of [
    ['day-totals', '工作台', '页面引入'],
    ['staff-forms', '人员', '全局引入'],
  ]) {
    const style = index.styles.find((item) => item.name === name);
    assert.deepEqual(style.owners, [owner]);
    assert.equal(style.scope, scope);
  }
}
