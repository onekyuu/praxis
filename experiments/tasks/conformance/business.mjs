import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { inProject, observe } from '../project.mjs';
import { cases } from './samples.mjs';

async function run(name) {
  if (name === 'exports') {
    const { ticket } = await import('./build/ticket.js');
    return [0, 9, 72, 1000, 12345].map((n) => ticket(n));
  }
  if (name === 'contract') {
    const { receipt } = await import('./build/receipt.js');
    return [0, 4, 5, 15, 101, 1000000].map((n) => receipt(n));
  }
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { JSDOM } = await import('jsdom');
  const { Scale } = await import('./build/Scale.js');
  const dom = JSDOM.fragment(renderToStaticMarkup(createElement(Scale)));
  return Array.from(dom.querySelectorAll('ol > li'), (li) => li.textContent);
}

const expected = {
  exports: ['T-0000', 'T-0009', 'T-0072', 'T-1000', 'T-12345'],
  contract: [
    [0, 0, 0],
    [4, 0, 4],
    [5, 1, 6],
    [15, 2, 17],
    [101, 10, 111],
    [1000000, 100000, 1100000],
  ],
  ticks: ['0%', '25%', '50%', '75%', '100%'],
};

export function business(name, project) {
  const { task } = cases[name];
  if (name === 'roles' || name === 'policy') {
    const output = execFileSync(
      process.execPath,
      [join(task, 'evaluate.mjs'), 'initial', project],
      { encoding: 'utf8', timeout: 30000 },
    );
    return JSON.parse(output);
  }
  return inProject(task, project, (dir) => {
    if (name === 'ticks') fs.symlinkSync(join(task, 'node_modules'), join(dir, 'node_modules'));
    const actual = observe(dir, run, name);
    return { functional: isDeepStrictEqual(actual, expected[name]), actual };
  });
}
