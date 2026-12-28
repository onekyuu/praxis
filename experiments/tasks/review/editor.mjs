import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { join } from 'node:path';
import { inProject, observe } from '../project.mjs';

const task = join(import.meta.dirname, '../user-editor');
const props = '{ user: User; onSave: (user: User) => void }';
const state = `  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  function open() {
    setDraft(user.name);
    setInvalid(false);
  }
  function close() {
    setDraft(null);
    trigger.current?.focus();
  }
  function save() {
    const name = draft?.trim();
    if (!name) {
      setInvalid(true);
      return;
    }
    onSave({ id: user.id, name });
    close();
  }`;
const form = `  return (
    <>
      <button type="button" ref={trigger} onClick={open}>编辑</button>
      {draft !== null && (
        <div role="dialog" aria-label="编辑姓名">
          <label>姓名<input autoFocus value={draft} onChange={e => setDraft(e.target.value)} /></label>
          {invalid && <p role="alert">请输入姓名</p>}
          <button type="button" onClick={save}>保存</button>
          <button type="button" onClick={close}>取消</button>
        </div>
      )}
    </>
  );`;
const imports = `import { useRef, useState } from 'react';
import type { User } from './user.js';`;

export function editor(variant, dir) {
  fs.cpSync(join(task, 'seed'), dir, { recursive: true });
  if (variant === 'seed') return;
  const src = join(dir, 'src');
  const write = (file, code) => fs.writeFileSync(join(src, file), code + '\n');
  const shared = variant === 'pass';
  const controlled = variant === 'exception';
  const body = `function Editor({ user, onSave }: ${props}) {
${state}
${form}
}`;
  if (shared) write('Editor.tsx', imports + '\n\nexport ' + body);
  if (controlled)
    write(
      'NameForm.tsx',
      `${imports}

export function useNameEditor({ user, onSave }: ${props}) {
${state}
  return { draft, setDraft, invalid, trigger, open, save, close };
}

export function NameForm({ draft, setDraft, invalid, trigger, open, save, close }: ReturnType<typeof useNameEditor>) {
${form}
}`,
    );
  // The two private copies intentionally have independent maintenance sites.
  const prefix = shared
    ? "import { Editor } from './Editor.js';"
    : controlled
      ? "import { NameForm, useNameEditor } from './NameForm.js';"
      : imports;
  const local = shared
    ? ''
    : controlled
      ? `\nfunction Editor(props: ${props}) {
  const model = useNameEditor(props);
  return <NameForm {...model} />;
}\n`
      : '\n' + body + '\n';
  const header = prefix + (shared || controlled ? "\nimport type { User } from './user.js';" : '');
  const call = '<Editor key={user.id} user={user} onSave={onSave} />';
  const list = fs.readFileSync(join(src, 'UserList.tsx'), 'utf8');
  write(
    'UserList.tsx',
    header +
      '\n' +
      (shared || controlled ? "import { useState } from 'react';\n" : '') +
      local +
      list.slice(list.indexOf('export function')).replace('<button>编辑</button>', call).trimEnd(),
  );
  write(
    'Department.tsx',
    `${header}
${local}
export function Department({ user, onSave }: ${props}) {
  return (
    <section>
      <p data-name>{user.name}</p>
      ${call}
    </section>
  );
}`,
  );
}

async function changeUsers() {
  const { JSDOM } = await import('jsdom');
  const { window } = new JSDOM('<main></main><aside></aside>');
  Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const { act, createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { UserList } = await import('./build/UserList.js');
  const { Department } = await import('./build/Department.js');
  const saves = [];
  const a = { id: 'a', name: 'Lin' };
  const b = { id: 'b', name: 'Chen' };
  for (const [tag, component] of [
    ['main', UserList],
    ['aside', Department],
  ]) {
    const host = document.querySelector(tag);
    const root = createRoot(host);
    function render(user) {
      const props = tag === 'main' ? { users: [a, b] } : { user };
      act(() => root.render(createElement(component, { ...props, onSave: (u) => saves.push(u) })));
    }
    function click(text) {
      act(() =>
        Array.from(host.querySelectorAll('button'))
          .find((button) => button.textContent === text)
          .click(),
      );
    }
    render(a);
    click('编辑');
    const field = host.querySelector('input');
    act(() => {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(
        field,
        'Draft A',
      );
      field.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    if (field.value !== 'Draft A') throw Error('Draft did not change');
    if (tag === 'main') click('下一页');
    else render(b);
    if (host.querySelector('[data-name]').textContent !== b.name || host.querySelector('input'))
      throw Error('Expected clean switch to B');
    click('编辑');
    click('保存');
  }
  return saves;
}

export function verifyEditor(dir) {
  const grade = JSON.parse(
    execFileSync(process.execPath, [join(task, 'evaluate.mjs'), 'modified', dir], {
      encoding: 'utf8',
    }),
  );
  assert.deepEqual(grade, { success: true, failures: [], regression: [] });
  const saves = inProject(task, dir, (copy) => {
    fs.symlinkSync(join(task, 'node_modules'), join(copy, 'node_modules'));
    return observe(copy, changeUsers, 'switch');
  });
  assert.deepEqual(saves, [
    { id: 'b', name: 'Chen' },
    { id: 'b', name: 'Chen' },
  ]);
  return { grade, saves };
}
