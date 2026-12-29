import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import fs from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { analyzer, readSeal } from '../evaluators/source/batch.mjs';
import { fingerprint, scan } from '../evaluators/source/snapshot.mjs';
import { scoringCriteria } from './calibration.mjs';
import { seal } from './checkpoint.mjs';
import { frozenMaterials, projects } from './inputs.mjs';
import { fixture } from './offline-client.mjs';
import { schedule } from './schedule.mjs';
import { evidenceVersion } from './review-evidence.mjs';

// 仅替换真实校准交接和跨栈预检。CLI、隔离配置、受测、盲核、结算与比较均用正式入口。
function offlineCalibration(root, inputs) {
  const calibration = new URL('./calibration.mjs', import.meta.url).href;
  const preflight = new URL('./preflight.mjs', import.meta.url).href;
  const result = {
    inputs,
    criteria: scoringCriteria(),
    analyzer: analyzer({ scripts: false }),
    evidenceVersion,
    blockers: [],
  };
  const modules = {
    [calibration]: `export * from '${calibration}?original'; export function readCalibration() { return null; }`,
    [preflight]: `export { checkProducts } from '${preflight}?original';
      export function preflight() { return ${JSON.stringify(result)}; }`,
  };
  const loader = join(root, 'offline.mjs');
  fs.writeFileSync(
    loader,
    `
    import { registerHooks } from 'node:module';
    const modules = ${JSON.stringify(modules)};
    registerHooks({ load(url, context, next) {
      if (!Object.hasOwn(modules, url)) return next(url, context);
      return { format: 'module', source: modules[url], shortCircuit: true };
    }});
  `,
  );
  return pathToFileURL(loader).href;
}

function offlineBatch(t, purpose) {
  const { root, client, product, plugin, settings } = fixture(t);
  const candidate = join(root, 'candidate');
  fs.cpSync(client, candidate, { recursive: true });
  const copy = join(candidate, relative(client, plugin));
  fs.writeFileSync(join(copy, 'sample.md'), '合成候选');
  const { model, effort, timeout } = settings;
  const reviewer = { model, effort, timeout };
  const forecast = { tokens: 30, uncachedInput: 19, seconds: 15, toolEvents: 0 };
  const stable = { ...product, client, evidence: '合成稳定版' };
  const changed = {
    ...product,
    client: candidate,
    digest: scan(copy).digest,
    evidence: '合成候选',
  };
  const release = purpose === 'release';
  const sessions = release ? 144 : 4;
  const plan = {
    purpose,
    selected: release ? [] : [{ project: 'admin-web', direction: 'review' }],
    seed: '3a'.repeat(32),
    handoff: 'offline',
    settings: { ...reviewer, reviewer },
    products: release
      ? { previous: { ...stable, released: true }, current: { ...changed, released: true } }
      : { stable: { ...stable, adopted: true }, candidate: changed },
    budget: {
      limits: {
        sessions,
        tokens: sessions * 30,
        uncachedInput: sessions * 19,
        seconds: sessions * 15,
        toolEvents: 0,
        humanSeconds: 5,
      },
      forecast: { generation: forecast, review: forecast, verification: forecast },
      verification: 1,
      setup: 0,
      calibration: 0,
    },
  };
  const batch = 'projects/' + randomInt(8000, 10000) + '-01-01-' + randomInt(100, 1000);
  const dir = join(import.meta.dirname, '../runs', batch);
  fs.mkdirSync(join(dir, '..'), { recursive: true });
  fs.mkdirSync(dir, { mode: 0o700 });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan));
  const inputs = release
    ? Object.fromEntries(projects.map((name) => [name, fingerprint(frozenMaterials(name).frozen)]))
    : settings.inputs;
  const loader = offlineCalibration(root, inputs);
  function cli(mode, ...args) {
    const result = spawnSync(
      process.execPath,
      ['--import', loader, 'run.mjs', mode, batch, ...args],
      {
        cwd: import.meta.dirname,
        env: { PATH: root + ':/usr/bin:/bin', HOME: root, TMPDIR: root, CODEX_HOME: client },
        timeout: 45000,
        encoding: 'utf8',
      },
    );
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(result.stderr || 'CLI 异常退出');
    return JSON.parse(result.stdout);
  }
  async function waitFor(phase) {
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline) {
      const state = cli('--status');
      if (state.phase === phase) return state;
      assert.equal(state.phase, 'running', state.reason);
      await sleep(150);
    }
    assert.fail('等待批次进入 ' + phase + ' 超时');
  }
  return { root, dir, cli, waitFor };
}

test('旧登记只读查询与另存复算不会修改原报告或复活额度', (t) => {
  const { dir, root, cli } = offlineBatch(t, 'tuning');
  const input = JSON.parse(fs.readFileSync(join(dir, 'plan.json')));
  const plan = { ...input, slots: schedule(input) };
  seal(dir, 'registration', plan);
  seal(dir, 'ledger', { registration: fingerprint(plan), entries: [], humanSeconds: 0 });
  fs.writeFileSync(join(dir, 'report.md'), '保留原停止决定');
  const before = scan(dir).digest;
  assert.equal(cli('--status').phase, 'legacy');
  assert.equal(cli('--report').outcome.completed, false);
  for (const mode of ['--resume', '--batch', '--run'])
    assert.throws(() => cli(mode), /旧格式|接管/);
  assert.equal(scan(dir).digest, before);
  assert(!fs.existsSync(join(root, 'calls')));
});

test('正式三版预检覆盖四个项目及两个方向，材料漂移时不发题', (t) => {
  const { root, dir, cli } = offlineBatch(t, 'release');
  const prepared = cli('--prepare');
  assert.equal(prepared.slots, 72);
  assert.equal(prepared.budget.reserved.sessions, 144);
  const registration = readSeal(dir, 'registration');
  const folder = fs.readdirSync(dir).find((name) => name.startsWith('.preflight-'));
  const checked = fs.readdirSync(join(dir, folder)).filter((name) => name !== 'reviewer');
  assert.equal(checked.length, 24);
  for (const name of checked) {
    const binding = JSON.parse(fs.readFileSync(join(dir, folder, name, 'binding.json')));
    assert.deepEqual(binding.slot, registration.slots[Number(name)]);
    assert.equal(binding.slot.repeat, 1);
  }
  seal(dir, 'authorization', {
    approved: true,
    registration: prepared.registration,
    evidence: '合成授权',
  });
  offlineCalibration(root, { ...registration.settings.inputs, 'admin-web': 'drift' });
  assert.throws(() => cli('--batch'), /登记条件变化 inputs/);
  assert(!fs.existsSync(join(root, 'calls')));
});

test('项目 CLI 从空批次完成两版审查、各自盲核、人工核验和原件复算', async (t) => {
  const { root, dir, cli, waitFor } = offlineBatch(t, 'tuning');
  const findings = [
    { reason: '合成发现一', locations: ['src/app/App.tsx:1'] },
    { reason: '合成发现二', locations: ['src/app/App.tsx:2'] },
  ];
  fs.writeFileSync(join(root, 'findings'), JSON.stringify(findings));
  fs.writeFileSync(join(root, 'hook-state'), 'pending-trust');
  assert.throws(() => cli('--prepare'), /pending-trust/);
  assert(!fs.existsSync(join(dir, 'registration.json')));
  fs.writeFileSync(join(root, 'hook-state'), 'available');
  const prepared = cli('--prepare');
  assert.equal(prepared.authorizedToLaunch, false);
  assert.equal(prepared.slots, 2);
  assert.throws(() => cli('--run'), /单场入口不能接管/);
  assert.throws(() => cli('--batch'), /authorization/);
  const approval = { approved: true, registration: prepared.registration, evidence: '合成授权' };
  seal(dir, 'authorization', { ...approval, registration: '其他批次' });
  assert.throws(() => cli('--batch'), /没有对应整轮授权/);
  for (const extension of ['json', 'sha256'])
    fs.renameSync(join(dir, 'authorization.' + extension), join(dir, 'wrong.' + extension));
  seal(dir, 'authorization', approval);
  fs.writeFileSync(join(root, 'hook-state'), 'pending-trust');
  assert.throws(() => cli('--batch'), /pending-trust/);
  assert(!fs.existsSync(join(root, 'calls')));

  fs.writeFileSync(join(root, 'hook-state'), 'available');
  assert.equal(cli('--batch').phase, 'running');
  const first = await waitFor('checking');
  assert.deepEqual(first.subjects, { completed: 2, planned: 2 });
  assert.deepEqual(first.verification, { completed: 2, planned: 2 });
  assert.equal(first.reserved.sessions, 0);
  assert.equal(first.spent.tokens, 120);
  assert.equal(first.spent.uncachedInput, 76);
  assert.throws(() => cli('--resume'), /首组/);
  assert.throws(() => cli('--resume', '--checked', 'wrong', '3', '模拟核验'), /凭据/);
  cli('--resume', '--checked', first.firstGroup, '3', '模拟核验');
  await waitFor('complete');
  const report = cli('--report');
  assert.deepEqual(report.progress.groups, { completed: 1, planned: 1 });
  assert.equal(report.outcome.completed, true);
  assert.equal(report.outcome.adopted, false);
  assert.equal(report.humanSeconds, 3);
  assert.equal(report.usage.fresh.sessions, 4);
  assert.equal(report.comparisons.length, 1);
  assert.equal(report.comparisons[0].baseline[0].counts.UNKNOWN, 1);
  assert.deepEqual(report.contrasts[0].uncachedInput, { stable: 19, candidate: 19 });
  for (const position of [0, 1]) {
    const packet = join(dir, 'verification-' + position + '-0', 'verification.json');
    assert.deepEqual(JSON.parse(fs.readFileSync(packet)).answer, findings);
    const result = readSeal(join(dir, 'score-' + position), 'results');
    assert.equal(result.rows.filter((row) => row.status === 'UNKNOWN').length, 1);
    assert.equal(result.issues.length, 2);
  }
  assert(fs.existsSync(join(dir, 'report.md')));
  const before = scan(dir).digest;
  assert.throws(() => cli('--resume'), /恢复/);
  assert.equal(scan(dir).digest, before);
  const calls = fs.readFileSync(join(root, 'calls'), 'utf8').trim().split('\n');
  assert.equal(calls.length, 4);
  assert.equal(new Set(calls).size, 4);
});
