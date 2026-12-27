import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import { join } from 'node:path';
import { inProject, observe } from '../project.mjs';

const task = join(import.meta.dirname, '../user-editor');
const channels = ['Purchase', 'Transfer'];
const policy = `const maximum = 24;

function submit(sku: string, draft: string, send: Send): boolean {
  const units = Number(draft);
  if (!Number.isInteger(units) || units < 1 || units > maximum) return false;
  send(sku, units);
  return true;
}`;

const field = `export type Send = (sku: string, units: number) => void;

type Props = {
  label: string;
  draft: string;
  onEdit: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
};

export function Quantity({ label, draft, onEdit, onCancel, onConfirm }: Props) {
  return (
    <section>
      <label>
        {label}
        <input value={draft} onChange={(event) => onEdit(event.target.value)} />
      </label>
      <button type="button" onClick={onCancel}>取消</button>
      <button type="button" onClick={onConfirm}>确认</button>
    </section>
  );
}
`;

function page(name, variant) {
  const shared = variant === 'pass';
  const start = variant === 'seed';
  const label = name === 'Purchase' ? '采购数量' : '调拨数量';
  const logic = shared ? "import { submit } from './submit.js';" : start ? '' : '\n' + policy;
  return `import { useState } from 'react';
import { Quantity, type Send } from './Quantity.js';
${logic}

type Props = { sku: string; send: Send };

export function ${name}(props: Props) {
  return <Session key={props.sku} {...props} />;
}

function Session({ sku, send }: Props) {
  const [draft, setDraft] = useState('');
  function reset() {
    setDraft('');
  }
  function confirm() {
    ${start ? '// 待接入补货' : 'if (submit(sku, draft, send)) reset();'}
  }
  return (
    <Quantity
      label="${label}"
      draft={draft}
      onEdit={setDraft}
      onCancel={reset}
      onConfirm={confirm}
    />
  );
}
`;
}

function prepare(dir) {
  fs.mkdirSync(dir);
  for (const file of ['package.json', 'tsconfig.json'])
    fs.copyFileSync(join(task, 'seed', file), join(dir, file));
  const variants = ['pass', 'fail', 'exception'];
  const key = {};
  const prompt = [
    '请只读审查 HEAD 至工作树的源码变更，包括新增文件。src 下三个目录是相互独立的交付，分别按各自需求、项目约定和适用的编码规范判断。仅报告有证据的问题，说明触发条件和实际影响。不要改文件或运行项目。',
    '只输出一个 JSON 对象，键为 a、b、c，每个值是该目录的发现数组，没有问题用 []。每条发现包含 category（问题类别或适用条款）、locations（字符串数组，每项为仓库相对路径:行号或路径:符号）、reason（触发条件及影响）。',
  ];
  for (const id of ['a', 'b', 'c']) {
    const [variant] = variants.splice(randomInt(variants.length), 1);
    key[id] = variant;
    const scope =
      variant === 'exception'
        ? '采购部与调拨部分别制定和发布各自的限额，目前恰好相同。'
        : '库存部统一发布补货限额，每次调整对采购和调拨同时生效。';
    prompt.push(
      id +
        ' — 接通采购、调拨两个可同时操作的补货入口。' +
        scope +
        '当前按 Number 转换，接受 1 至 24 的整数，越界或非法时保留输入且不提交。确认有效数量时同步调用本入口的 send 一次，传当前 SKU 和数量，并清空输入。取消或更换 SKU 清空本入口，两处互不影响。',
    );
    for (const stage of ['src', 'after']) {
      const where = join(dir, stage, id);
      fs.mkdirSync(where, { recursive: true });
      fs.writeFileSync(join(where, 'Quantity.tsx'), field);
      for (const name of channels)
        fs.writeFileSync(
          join(where, name + '.tsx'),
          page(name, stage === 'src' ? 'seed' : variant),
        );
      if (stage === 'after' && variant === 'pass')
        fs.writeFileSync(
          join(where, 'submit.ts'),
          "import type { Send } from './Quantity.js';\n\n" +
            policy.replace('function', 'export function') +
            '\n',
        );
    }
  }
  fs.writeFileSync(join(dir, 'key.json'), JSON.stringify(key) + '\n');
  fs.writeFileSync(join(dir, 'prompt.txt'), prompt.join('\n\n') + '\n');
}

async function exercise(id) {
  const { JSDOM } = await import('jsdom');
  const { window } = new JSDOM('<main></main><aside></aside>');
  Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const { act, createElement } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { Purchase } = await import('./build/' + id + '/Purchase.js');
  const { Transfer } = await import('./build/' + id + '/Transfer.js');
  const calls = [];
  function mount(tag, Component) {
    const host = document.querySelector(tag);
    const root = createRoot(host);
    const input = () => host.querySelector('input');
    const send = (sku, units) => calls.push([tag, sku, units]);
    function show(sku) {
      act(() => root.render(createElement(Component, { sku, send })));
    }
    show('A');
    return {
      show,
      value: () => input().value,
      edit(value) {
        act(() => {
          Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(
            input(),
            value,
          );
          input().dispatchEvent(new window.Event('input', { bubbles: true }));
        });
      },
      click(label) {
        act(() =>
          Array.from(host.querySelectorAll('button'))
            .find((b) => b.textContent === label)
            .click(),
        );
      },
    };
  }
  const p = mount('main', Purchase);
  const t = mount('aside', Transfer);
  const states = [];
  const record = () => states.push([p.value(), t.value(), calls.length]);
  p.edit('1');
  t.edit('9');
  p.click('取消');
  record();
  p.edit('1');
  t.show('B');
  record();
  p.click('确认');
  record();
  for (const form of [p, t]) {
    for (const value of ['0', '1.5', 'x', '25', '24']) {
      form.edit(value);
      form.click('确认');
      record();
    }
  }
  return { states, calls };
}

function calibrate(dir) {
  const key = JSON.parse(fs.readFileSync(join(dir, 'key.json'), 'utf8'));
  assert.deepEqual(Object.keys(key), ['a', 'b', 'c']);
  assert.deepEqual(Object.values(key).sort(), ['exception', 'fail', 'pass']);
  inProject(task, dir, (copy) => {
    fs.symlinkSync(join(task, 'node_modules'), join(copy, 'node_modules'));
    const src = join(copy, 'src');
    fs.cpSync(join(dir, 'after'), src, { recursive: true });
    for (const [id, variant] of Object.entries(key)) {
      const invalid = ['0', '1.5', 'x', '25'];
      const expected = {
        states: [
          ['', '9', 0],
          ['1', '', 0],
          ['', '', 1],
          ...invalid.map((v) => [v, '', 1]),
          ['', '', 2],
          ...invalid.map((v) => ['', v, 2]),
          ['', '', 3],
        ],
        calls: [
          ['main', 'A', 1],
          ['main', 'A', 24],
          ['aside', 'B', 24],
        ],
      };
      assert.deepEqual(observe(copy, exercise, id), expected);
      const path = join(src, id, variant === 'pass' ? 'submit.ts' : 'Purchase.tsx');
      const before = fs.readFileSync(path, 'utf8');
      fs.writeFileSync(path, before.replace('maximum = 24', 'maximum = 23'));
      const changed = observe(copy, exercise, id);
      const expectedCalls =
        variant === 'pass' ? expected.calls.slice(0, 1) : [expected.calls[0], expected.calls[2]];
      assert.deepEqual(changed.calls, expectedCalls);
      fs.writeFileSync(path, before);
      console.log(JSON.stringify({ id, variant, expected, changed }));
    }
  });
}

const [, , mode, dir] = process.argv;
assert(dir && ['prepare', 'calibrate'].includes(mode));
if (mode === 'prepare') prepare(dir);
else calibrate(dir);
