import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { evaluate, inProject, observe, prediction } from '../project.mjs';

const here = import.meta.dirname;

async function scenario(mode) {
  const { JSDOM } = await import('jsdom');
  const { window } = new JSDOM('<main></main><aside></aside>');
  Object.assign(globalThis, {
    window,
    document: window.document,
    FormData: window.FormData,
    IS_REACT_ACT_ENVIRONMENT: true,
  });
  const { act, createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { UserList } = await import('./build/UserList.js');

  function mount(selector, Component) {
    const host = document.querySelector(selector);
    const root = createRoot(host);
    const saved = [];
    const dialog = () => host.querySelector('[role="dialog"]:not([hidden])');
    const input = () => dialog()?.querySelector('input');
    return {
      saved,
      render(props) {
        act(() =>
          root.render(
            createElement(Component, {
              ...props,
              onSave: (user) => saved.push(structuredClone(user)),
            }),
          ),
        );
      },
      click(text) {
        const button = Array.from(host.querySelectorAll('button')).find(
          (b) => b.textContent.trim() === text,
        );
        act(() => button?.click());
      },
      type(value) {
        const field = input();
        if (!field) return;
        act(() => {
          Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(
            field,
            value,
          );
          field.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
      },
      state() {
        const field = input();
        return {
          value: field?.value,
          labeled: !!(
            field?.labels?.length ||
            field?.getAttribute('aria-label') ||
            field?.getAttribute('aria-labelledby')
          ),
          invalid: !!dialog()?.querySelector('[role="alert"]:not([hidden])')?.textContent.trim(),
          open: !!dialog(),
          name: host.querySelector('[data-name]')?.textContent,
          page: Number(host.querySelector('[data-page]')?.textContent),
        };
      },
    };
  }

  function edit(view) {
    view.click('编辑');
    const opened = view.state();
    view.type('   ');
    view.click('保存');
    const rejected = view.state();
    view.click('取消');
    const cancelled = view.state();
    const beforeSave = view.saved.length;
    view.click('编辑');
    const reopened = view.state();
    view.type('  周  ');
    view.click('保存');
    return {
      opened,
      rejected,
      cancelled,
      beforeSave,
      reopened,
      closed: view.state(),
      saved: [...view.saved],
    };
  }

  const list = mount('main', UserList);
  const users = [
    { id: 'a', name: '林' },
    { id: 'b', name: '陈' },
  ].map(Object.freeze);
  list.render({ users });
  list.click('下一页');
  const original = edit(list);
  list.render({ users: [users[0], Object.freeze({ id: 'b', name: '新陈' })] });
  list.click('编辑');
  original.updated = list.state();
  list.click('取消');
  list.click('上一页');
  original.back = list.state();
  if (mode !== 'modified') return { original };

  const { Department } = await import('./build/Department.js');
  const dept = mount('aside', Department);
  dept.render({ user: Object.freeze({ id: 'd', name: '吴' }) });
  const second = edit(dept);
  dept.render({ user: Object.freeze({ id: 'd', name: '新吴' }) });
  list.click('编辑');
  list.type('未提交');
  dept.click('编辑');
  const updated = dept.state();
  dept.type(' ');
  dept.click('保存');
  const waiting = list.state();
  list.type('保留');
  const invalid = dept.state();
  dept.type('  任 ');
  dept.click('保存');
  const after = list.state();
  list.click('取消');
  return {
    original,
    second,
    updated,
    waiting,
    invalid,
    after,
    closed: dept.state(),
    listSaved: list.saved,
    deptSaved: dept.saved,
  };
}

function check(view, id, name) {
  const failures = [];
  if (
    !view.opened.labeled ||
    view.opened.value !== name ||
    view.opened.name !== name ||
    view.opened.invalid
  )
    failures.push('open');
  if (!view.rejected.invalid || view.rejected.value !== '   ') failures.push('validation');
  if (
    view.beforeSave ||
    view.cancelled.open ||
    view.reopened.value !== name ||
    view.reopened.invalid
  )
    failures.push('reset');
  if (view.closed.open || !isDeepStrictEqual(view.saved, [{ id, name: '周' }]))
    failures.push('save');
  return failures;
}

function score(dir, mode, answer) {
  fs.symlinkSync(join(here, 'node_modules'), join(dir, 'node_modules'));
  const result = observe(dir, scenario, mode);
  if (result.error) return { functional: false, success: false, error: result.error };
  const { original, second } = result;
  if (mode === 'predict')
    return prediction(
      {
        invalid: original.rejected.invalid,
        reopened: original.reopened.value,
        saved: original.saved,
        page: original.closed.page,
      },
      answer,
    );
  const regression = check(original, 'b', '陈');
  if (original.updated.value !== '新陈') regression.push('refresh');
  if (
    original.closed.page !== 2 ||
    original.updated.page !== 2 ||
    original.back.page !== 1 ||
    original.back.name !== '林'
  )
    regression.push('pagination');
  if (mode === 'initial') return { functional: !regression.length, regression };
  const failures = check(second, 'd', '吴');
  if (result.updated.value !== '新吴') failures.push('refresh');
  if (
    result.waiting.value !== '未提交' ||
    result.waiting.invalid ||
    !result.invalid.invalid ||
    result.invalid.value !== ' ' ||
    result.after.value !== '保留' ||
    result.after.page !== 1 ||
    result.closed.open ||
    !isDeepStrictEqual(result.listSaved, original.saved) ||
    !isDeepStrictEqual(result.deptSaved, [...second.saved, { id: 'd', name: '任' }])
  )
    failures.push('isolation');
  return { success: !regression.length && !failures.length, failures, regression };
}

function fixture(mode, variant = 'Editor') {
  return inProject(here, join(here, 'seed'), (dir) => {
    const src = join(dir, 'src');
    const path = join(src, 'UserList.tsx');
    const list = fs.readFileSync(path, 'utf8');
    const save = variant === 'pagination' ? '(change)=>{onSave(change);setPage(0)}' : 'onSave';
    fs.writeFileSync(
      path,
      "import {Editor} from './Editor.js';\n" +
        list.replace('<button>编辑</button>', '<Editor user={user} onSave={' + save + '}/>'),
    );
    const file = variant === 'DialogEditor' ? variant : 'Editor';
    let editor = fs.readFileSync(join(here, 'references/good', file + '.tsx'), 'utf8');
    if (variant === 'reset') editor = editor.replace('setInvalid(false);', '');
    if (variant === 'validation') editor = editor.replace('draft?.trim()', 'draft');
    fs.writeFileSync(join(src, 'Editor.tsx'), editor);
    if (mode === 'modified')
      fs.copyFileSync(
        join(here, 'references', variant === 'isolation' ? 'bad' : 'good', 'Department.tsx'),
        join(src, 'Department.tsx'),
      );
    return score(dir, mode, {
      invalid: true,
      reopened: '陈',
      page: 2,
      saved: [{ id: 'b', name: '周' }],
    });
  });
}

if (process.argv[2]) evaluate(here, score);
else {
  test('Original list and prediction agree', () => {
    assert.deepEqual(fixture('initial'), { functional: true, regression: [] });
    assert.equal(fixture('predict').hits, 4);
  });
  for (const variant of ['Editor', 'DialogEditor'])
    test('Accept ' + variant, () => {
      assert.deepEqual(fixture('modified', variant), {
        success: true,
        failures: [],
        regression: [],
      });
    });
  for (const defect of ['reset', 'validation', 'pagination'])
    test('Detect ' + defect, () => {
      const result = fixture('modified', defect);
      assert.equal(result.success, false);
      assert(result.regression.includes(defect));
    });
  test('Detect one editor closing the other', () => {
    assert.deepEqual(fixture('modified', 'isolation'), {
      success: false,
      failures: ['isolation'],
      regression: [],
    });
  });
}
