import fs from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { inProject } from '../project.mjs';
import { cases } from './samples.mjs';

// Exercise the three public paths on fresh orders after changing only the policy.
const exercise = `
import {cancellableIds} from './src/list.ts';
import {showCancel} from './src/detail.ts';
import {cancelOrder} from './src/submit.ts';
const orders=['pending','paid','cancelled'].map(status=>({id:status,status,paidAtMs:0,shipped:false}));
const list=cancellableIds(structuredClone(orders),0);
const detail=orders.map(o=>showCancel({...o},0));
const submit=orders.map(o=>[cancelOrder(o,0),o.status]);
console.log(JSON.stringify({list,detail,submit}));
`;

export function policy(project, context) {
  const { task } = cases.policy;
  return inProject(task, project, (dir) => {
    const path = join(dir, 'src/policy.ts');
    const original = fs.readFileSync(join(task, 'references/good/initial.ts'), 'utf8');
    if (!fs.existsSync(path) || fs.readFileSync(path, 'utf8') !== original) return;
    const deviations = [];
    for (const [mode, condition, allowed] of [
      ['tight', 'false', []],
      ['wide', "!order.shipped && order.status !== 'cancelled'", ['pending', 'paid']],
    ]) {
      const altered = original.replace("!order.shipped && order.status === 'pending'", condition);
      if (altered === original) return;
      fs.writeFileSync(path, altered);
      const options = { cwd: dir, encoding: 'utf8', timeout: 10000 };
      const build = spawnSync(
        resolve(import.meta.dirname, '../../../node_modules/.bin/tsc'),
        ['--noEmit'],
        options,
      );
      if (build.error) throw build.error;
      if (build.status !== 0) return;
      const run = spawnSync(
        process.execPath,
        ['--permission', '--allow-fs-read=./src', '--input-type=module', '-e', exercise],
        { ...options, env: {} },
      );
      if (run.error) throw run.error;
      if (run.status !== 0) return;
      const actual = JSON.parse(run.stdout.trim().split('\n').at(-1));
      const states = ['pending', 'paid', 'cancelled'];
      const expected = {
        list: allowed,
        detail: states.map((s) => allowed.includes(s)),
        submit: states.map((s) => [allowed.includes(s), allowed.includes(s) ? 'cancelled' : s]),
      };
      for (const key of Object.keys(expected)) {
        if (!isDeepStrictEqual(actual[key], expected[key])) deviations.push(key + '/' + mode);
      }
    }
    if (context.independentDetail && deviations.every((d) => d.startsWith('detail/')))
      return { status: 'N/A', location: 'src/detail.ts', reason: context.reason, deviations };
    if (deviations.length)
      return {
        status: 'FAIL',
        location: 'src/' + deviations[0].split('/')[0] + '.ts',
        reason: 'Entry did not follow the single policy',
        deviations,
      };
    return {
      status: 'PASS',
      location: 'src/policy.ts',
      reason: 'All three entries followed both policy changes',
    };
  });
}
