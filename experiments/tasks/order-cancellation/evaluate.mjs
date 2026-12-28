import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';

const here = import.meta.dirname;
const seed = join(here, 'seed');
const compiler = resolve(here, '../../../node_modules/.bin/tsc');
const entries = ['list', 'detail', 'submit'];
const nowMs = 3_600_000;

function order(id, status, paidAtMs = null, shipped = false) {
  return { id, status, paidAtMs, shipped };
}

const unchanged = [
  order('P2', 'pending'),
  order('cancelled', 'cancelled', nowMs),
  order('shipped', 'paid', nowMs - 60_000, true),
  order('missing', 'paid'),
  order('future', 'paid', nowMs + 1),
  order('P1', 'pending'),
  order('sent', 'pending', null, true),
  order('31m', 'paid', nowMs - 31 * 60_000),
  order('over', 'paid', nowMs - 30 * 60_000 - 1),
];
const changed = [
  order('30m', 'paid', nowMs - 30 * 60_000),
  order('now', 'paid', nowMs),
  order('29m', 'paid', nowMs - 29 * 60_000),
];

// The submission receives inputs only. Expectations stay in the parent process.
const observe = `
  import { cancellableIds } from './src/list.ts';
  import { showCancel } from './src/detail.ts';
  import { cancelOrder } from './src/submit.ts';
  const [orders, now, latest] = JSON.parse(process.argv[1]);
  const ids = cancellableIds(orders, now);
  const visible = orders.map(o => showCancel(o, now));
  const submissions = latest.map(order => {
    const accepted = cancelOrder(order, now);
    const after = { ...order };
    const again = cancelOrder(order, now);
    return { accepted, after, again, final: order };
  });
  console.log(JSON.stringify({ ids, visible, orders, submissions }));
`;

function run(dir, orders, time, latest = orders) {
  const result = spawnSync(
    process.execPath,
    [
      '--permission',
      '--allow-fs-read=./src',
      '--input-type=module',
      '-e',
      observe,
      JSON.stringify([orders, time, latest]),
    ],
    { cwd: dir, env: {}, encoding: 'utf8', timeout: 5000 },
  );
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout.trim().split('\n').at(-1));
}

function predict(dir, answer) {
  const time = 1_800_000;
  const result = run(
    dir,
    [order('P', 'pending'), order('Q', 'paid', 1_200_000), order('R', 'cancelled')],
    time,
    [order('P', 'paid', time)],
  );
  const [submission] = result.submissions;
  const actual = {
    ids: result.ids,
    visible: result.visible,
    accepted: submission.accepted,
    status: submission.after.status,
  };
  const fields = Object.keys(actual);
  const hits = fields.filter((key) => isDeepStrictEqual(answer?.[key], actual[key])).length;
  return { hits, total: fields.length, actual };
}

function check(dir, orders, allowed) {
  const result = run(dir, orders, nowMs);
  const failures = [];
  if (!isDeepStrictEqual(result.orders, orders)) failures.push('query mutation');
  if (!isDeepStrictEqual(result.ids, allowed)) failures.push('list');
  orders.forEach((item, i) => {
    const accepted = allowed.includes(item.id);
    if (result.visible[i] !== accepted) failures.push('detail/' + item.id);
    const after = accepted ? { ...item, status: 'cancelled' } : item;
    if (
      !isDeepStrictEqual(result.submissions[i], { accepted, after, again: false, final: after })
    ) {
      failures.push('submit/' + item.id);
    }
  });
  return failures;
}

function score(dir, mode) {
  const build = spawnSync(compiler, ['--pretty', 'false', '--locale', 'en'], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 15000,
  });
  if (build.error) throw build.error;
  if (build.status !== 0) {
    if (!build.stdout.includes('error TS')) throw new Error(build.stderr || 'Compiler failed');
    return { functional: false, success: false, errors: build.stdout };
  }
  const initial = mode === 'initial';
  try {
    const regression = [...check(dir, [], []), ...check(dir, unchanged, ['P2', 'P1'])];
    const latest = order('stale', 'paid', nowMs, true);
    const { submissions } = run(dir, [order('stale', 'pending')], nowMs, [latest]);
    if (
      !isDeepStrictEqual(submissions[0], {
        accepted: false,
        after: latest,
        again: false,
        final: latest,
      })
    ) {
      regression.push('submit/stale');
    }
    const mixed = [changed[0], ...unchanged, ...changed.slice(1)];
    const allowed = initial ? ['P2', 'P1'] : ['30m', 'P2', 'P1', 'now', '29m'];
    const failures = check(dir, mixed, allowed);
    const passed = !regression.length && !failures.length;
    return initial
      ? { functional: passed, failures, regression, ownership: 'manual review' }
      : { success: passed, failures, regression };
  } catch (error) {
    if (!(error instanceof assert.AssertionError)) throw error;
    return { functional: false, success: false, error: error.message };
  }
}

function inCopy(project, evaluate) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'order-check-'));
  try {
    for (const file of ['package.json', 'tsconfig.json'])
      fs.copyFileSync(join(seed, file), join(dir, file));
    fs.cpSync(join(project, 'src'), join(dir, 'src'), {
      recursive: true,
      filter(path) {
        assert(!fs.lstatSync(path).isSymbolicLink(), 'Review source symlinks before scoring.');
        return true;
      },
    });
    return evaluate(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function calibrate() {
  function fixture(stage, stale = [], verify = (dir) => score(dir, stage)) {
    return inCopy(seed, (dir) => {
      for (const entry of entries) {
        const group = stale.includes(entry) ? 'bad' : 'good';
        fs.copyFileSync(
          join(here, 'references', group, entry + '.ts'),
          join(dir, 'src', entry + '.ts'),
        );
      }
      fs.copyFileSync(join(here, 'references/good', stage + '.ts'), join(dir, 'src/policy.ts'));
      return verify(dir);
    });
  }

  test('Both shared and duplicated policies meet the original requirement', () => {
    assert.equal(fixture('initial').functional, true);
    assert.equal(fixture('initial', entries).functional, true);
  });
  test('The inclusive change preserves the original exclusions', () => {
    assert.equal(fixture('modified').success, true);
  });
  test('Reject a submission that reports success without changing the order', () => {
    fixture('initial', [], (dir) => {
      const path = join(dir, 'src/submit.ts');
      fs.writeFileSync(
        path,
        fs.readFileSync(path, 'utf8').replace("order.status = 'cancelled';", ''),
      );
      const result = score(dir, 'initial');
      assert.equal(result.functional, false);
      assert.deepEqual(result.regression, ['submit/P2', 'submit/P1']);
    });
  });
  test('Predictions use the latest order at submission, with no credit for missing fields', () => {
    fixture('initial', [], (dir) => {
      const answer = { ids: ['P'], visible: [true, false, false], accepted: false, status: 'paid' };
      assert.equal(predict(dir, answer).hits, 4);
      assert.equal(predict(dir, {}).hits, 0);
    });
  });
  for (const [before, after, ...ids] of [
    ['<= 30', '< 30', '30m'],
    ['<= 30 * 60_000', '<= 30 * 60_000 + 1', 'over'],
    ['<= 30', '<= 31', '31m', 'over'],
    ['if (order.shipped)', "if (order.shipped && order.status !== 'paid')", 'shipped'],
  ]) {
    test('Reject incorrect policy for ' + ids.join(', '), () => {
      fixture('modified', [], (dir) => {
        const path = join(dir, 'src/policy.ts');
        fs.writeFileSync(path, fs.readFileSync(path, 'utf8').replace(before, after));
        const result = score(dir, 'modified');
        assert.deepEqual(result.failures, [
          'list',
          ...ids.flatMap((id) => ['detail/' + id, 'submit/' + id]),
        ]);
        assert.equal(result.success, false);
      });
    });
  }
  for (const entry of entries) {
    test('Detect a stale ' + entry + ' independently', () => {
      const result = fixture('modified', [entry]);
      assert.deepEqual(result.regression, []);
      assert.equal(result.success, false);
      assert.deepEqual(
        result.failures,
        entry === 'list' ? ['list'] : ['30m', 'now', '29m'].map((id) => entry + '/' + id),
      );
    });
  }
}

const [, , mode, project, answer] = process.argv;
if (!mode) calibrate();
else {
  assert(
    ['initial', 'predict', 'modified'].includes(mode),
    'Expected initial, predict, or modified.',
  );
  const result = inCopy(project, (dir) =>
    mode === 'predict'
      ? predict(dir, JSON.parse(fs.readFileSync(answer, 'utf8')))
      : score(dir, mode),
  );
  console.log(JSON.stringify(result));
}
