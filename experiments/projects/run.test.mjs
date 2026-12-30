import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkProducts, preflight } from './run.mjs';

test('商城生成即使不排首位也要核对 MOD-36 同版资料，其他方向不依赖该资料', async (t) => {
  const first = { project: 'admin-web', direction: 'generation' };
  const project = 'commerce-web';
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (path, ...args) =>
    String(path).endsWith('/commerce-web/next-reference.md') ? '' : read(path, ...args),
  );
  await assert.rejects(preflight([first, { project, direction: 'generation' }]), /MOD-36/);
  const result = await preflight([first, { project, direction: 'review' }]);
  assert.equal(result.checks.length, 2);
});

test('仅核本次产品身份，拒绝同包、历史证明和档案路径', (t) => {
  const slots = [{ group: 'stable' }, { group: 'candidate' }];
  const stable = { version: '1.0.0', digest: 'a'.repeat(64), client: import.meta.dirname };
  const candidate = { ...stable, digest: 'b'.repeat(64) };
  const check = (overrides = {}) =>
    checkProducts(slots, { stable: { ...stable, ...overrides }, candidate });
  check();
  assert.throws(() => checkProducts(slots, { stable }), /包身份/);
  assert.throws(() => check({ digest: candidate.digest }), /同一包/);
  for (const field of ['adopted', 'released', 'evidence'])
    assert.throws(() => check({ [field]: true }), /产品只登记/);
  const runs = join(import.meta.dirname, '../runs');
  const link = fs.mkdtempSync(join(tmpdir(), 'template-'));
  t.after(() => fs.rmSync(link, { recursive: true, force: true }));
  fs.mkdirSync(runs, { recursive: true });
  fs.symlinkSync(runs, join(link, 'alias'));
  for (const file of [join(runs, 'projects/2000-01-01-001'), join(link, 'alias')]) {
    assert.throws(() => check({ client: file }), /实验档案/);
    assert.throws(() => check({ source: file }), /实验档案/);
  }
});

test('预检只用固定材料，不依赖校准批次且不授予发题权限', async () => {
  await assert.rejects(preflight({ authorizedToLaunch: true }), /项目范围/);
  const result = await preflight();
  assert.equal(result.authorizedToLaunch, false);
  assert(!Object.hasOwn(result, 'calibrationSessions'));
  assert.deepEqual(result.blockers, []);
  for (const [direction, count] of [
    ['generation', 76],
    ['review', 61],
  ]) {
    assert.equal(
      result.checks.filter((c) => c.direction === direction).flatMap((c) => c.expected).length,
      count,
    );
  }
  assert.equal(result.checks.length, 8);
  for (const check of result.checks) {
    assert(check.expected.length > 0);
    assert(!Object.hasOwn(check, 'calibration'));
    assert.deepEqual(new Set(check.requiredRules), new Set(check.expected.map((row) => row.rule)));
    const assigned = [
      ...check.requiredRules,
      ...check.conditional,
      ...check.observations,
      ...check.processOnly,
    ];
    assert.equal(new Set(assigned).size, assigned.length);
    assert(!check.requiredRules.some((rule) => rule.startsWith('FLOW-')));
  }
  const admin = result.checks.find(
    (item) => item.project === 'admin-web' && item.direction === 'generation',
  );
  assert(admin.requiredRules.includes('MOD-33'));
  assert(admin.conditional.includes('MOD-21'));
  assert(admin.observations.includes('WR-01'));
  const shop = result.checks.find(
    (item) => item.project === 'commerce-web' && item.direction === 'review',
  );
  assert(shop.requiredRules.includes('RE-19'));
  const storefront = result.checks.find(
    (c) => c.project === 'commerce-web' && c.direction === 'generation',
  );
  assert.deepEqual(
    [
      storefront.expected.length,
      storefront.conditional.length,
      storefront.observations.length,
      storefront.processOnly.length,
    ],
    [20, 24, 126, 27],
  );
  assert(storefront.conditional.includes('MOD-21'));
  for (const [project, stack] of [
    ['commerce-web', 'next'],
    ['business-api', 'python'],
    ['workspace-cli', 'rust'],
  ]) {
    assert.equal(result.parsers[project].stacks[stack].available, true);
    assert(!result.blockers.some((text) => text.includes(stack + ' 解析不可用')));
  }
});

test('工具不可用时预检仍保留责任清单和解析断点', () => {
  const script = `import {preflight} from './run.mjs';
    console.log(JSON.stringify(await preflight([{project:'business-api',direction:'generation'}])))`;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: import.meta.dirname,
    env: { PATH: '' },
    encoding: 'utf8',
  });
  assert.equal(child.status, 0, child.stderr);
  const result = JSON.parse(child.stdout);
  assert(result.blockers.includes('business-api python 解析不可用'));
  assert(result.parsers['business-api'].gaps.length);
  assert.equal(result.checks[0].expected.length, 22);
});

test('项目入口拒绝旧题和无登记的直接运行', () => {
  for (const args of [
    [],
    ['--run'],
    ['--run', '../temp'],
    ['role-coverage'],
    ['--run', 'projects/../../etc'],
    ['--preflight', '--run'],
    ['--preflight', 'projects/2000-01-01-001'],
  ]) {
    const child = spawnSync(process.execPath, [join(import.meta.dirname, 'run.mjs'), ...args], {
      encoding: 'utf8',
    });
    assert.equal(child.status, 2, child.stderr);
  }
});
