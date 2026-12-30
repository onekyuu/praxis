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
import { calibrationVersion, guidanceDigest, scoringCriteria } from './calibration.mjs';
import { seal } from './checkpoint.mjs';
import { frozenMaterials, subjects } from './inputs.mjs';
import { fixture, readingFixture } from './offline-client.mjs';
import { schedule } from './schedule.mjs';
import { requiredPositions } from './coverage.mjs';
import { evidenceVersion } from './review-evidence.mjs';
import { reuseConflicts, validateReuse } from './reuse.mjs';
import { executionVersion } from './decision.mjs';

// 仅模拟校准内容和跨栈预检。交接材料与实际登记均经过正式封存和读取。
const calibration = { version: calibrationVersion, guidance: guidanceDigest(), sources: [] };
function offlineCalibration(root, inputs, scope = subjects) {
  const preflight = new URL('./preflight.mjs', import.meta.url).href;
  const capabilities = new URL('./capabilities.mjs', import.meta.url).href;
  const result = {
    inputs,
    checks: scope.map(({ project, direction }) => {
      const expected = requiredPositions({ project, direction });
      return {
        project,
        direction,
        expected,
        conditional: ['MOD-21'],
        observations: [],
        processOnly: [],
        gaps: [],
        calibration: Object.fromEntries(
          expected.map((x) => [x.rule, { paired: true, observed: ['PASS', 'FAIL'] }]),
        ),
      };
    }),
    criteria: scoringCriteria({ ...calibration, original: {} }),
    analyzer: analyzer({ scripts: false }),
    evidenceVersion,
    blockers: [],
  };
  const modules = {
    [preflight]: `export { checkProducts } from '${preflight}?original';
      export function preflight() { return ${JSON.stringify(result)}; }`,
    [capabilities]: `export * from '${capabilities}?original';
      export function coveredRules() {
        return new Set(${JSON.stringify(result.checks.flatMap((c) => Object.keys(c.calibration)))});
      }`,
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

function batchDirectory(t) {
  const batch = 'projects/' + randomInt(8000, 10000) + '-01-01-' + randomInt(100, 1000);
  const dir = join(import.meta.dirname, '../runs', batch);
  fs.mkdirSync(join(dir, '..'), { recursive: true });
  fs.mkdirSync(dir, { mode: 0o700 });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return { batch, dir };
}

function offlineBatch(t, purpose, direction = 'review') {
  const handoff = batchDirectory(t);
  seal(handoff.dir, 'calibration', calibration);
  seal(handoff.dir, 'source-criteria', {});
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
  const sessions = release ? 144 : purpose === 'candidate' ? 24 : 4;
  const plan = {
    purpose,
    selected: release ? [] : [{ project: 'admin-web', direction }],
    seed: '3a'.repeat(32),
    handoff: handoff.batch,
    decision: {
      claim: '核对执行路径',
      scopeBasis: '按用途选定',
      estimateBasis: '模拟客户端固定账单',
      mode: 'observe',
      formula: { kind: 'observation' },
    },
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
  if (purpose === 'candidate') {
    plan.controls = [{ project: 'business-api', direction: 'review' }];
    plan.decision.scopeBasis = { extent: 'local', reason: '核对后台样式及其他项目的审查' };
    const { rule, responsibility } = requiredPositions(plan.selected[0])[0];
    plan.decision.formula = {
      kind: 'quality',
      targets: [
        {
          ...plan.selected[0],
          rule,
          responsibility,
          status: direction === 'review' ? 'HIT' : 'PASS',
        },
      ],
    };
    plan.decision.mode = 'decide';
  }
  const { batch, dir } = batchDirectory(t);
  fs.writeFileSync(join(dir, 'plan.json'), JSON.stringify(plan));
  const scope = release ? subjects : [...plan.selected, ...(plan.controls ?? [])];
  const inputs = Object.fromEntries(
    new Set(scope.map((s) => s.project))
      .values()
      .map((name) => [name, fingerprint(frozenMaterials(name).frozen)]),
  );
  const loader = offlineCalibration(root, inputs, scope);
  function cli(mode, ...args) {
    const result = spawnSync(
      process.execPath,
      ['--import', loader, 'run.mjs', mode, batch, ...args],
      {
        cwd: import.meta.dirname,
        env: {
          PATH: root + ':/usr/bin:/bin',
          HOME: root,
          TMPDIR: root,
          CODEX_HOME: client,
          ADMIN_WEB_TYPESCRIPT: process.env.ADMIN_WEB_TYPESCRIPT,
        },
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
      assert(
        state.phase === 'running' ||
          (phase === 'stopped' && state.phase === 'draining') ||
          (phase === 'paused' && state.phase === 'pausing'),
        state.reason,
      );
      await sleep(150);
    }
    assert.fail('等待批次进入 ' + phase + ' 超时');
  }
  return { root, dir, cli, waitFor, handoff };
}

test('主选和对照各按集合核对，角色、实际顺序与执行条件仍须一致', () => {
  const a = { project: 'admin-web', direction: 'review' },
    b = { ...a, direction: 'generation' };
  const c = { project: 'business-api', direction: 'review' },
    d = { ...c, direction: 'generation' };
  const original = {
    batch: 'projects/2000-01-01-001',
    execution: executionVersion,
    purpose: 'candidate',
    selected: [a, b],
    controls: [c, d],
    seed: '0a'.repeat(32),
    decision: { scopeBasis: { extent: 'local', reason: '保护未改入口' } },
    reuse: { allowReference: true, newSamplesOnly: true },
    settings: { permissions: 'read-only', tools: { runner: 'original' } },
    budget: { verification: 1 },
    coverage: [a, b, c, d],
  };
  original.slots = schedule(original);
  const target = {
    ...original,
    batch: 'projects/2000-01-01-002',
    selected: [b, a],
    controls: [d, c],
    decision: { scopeBasis: { extent: 'local', reason: '保护未改入口。' } },
    reuse: {
      allowReference: false,
      newSamplesOnly: false,
      source: { batch: original.batch, registration: fingerprint(original) },
    },
  };
  assert.deepEqual(schedule(target), original.slots);
  assert.deepEqual(reuseConflicts(target, original), []);
  assert.deepEqual(reuseConflicts({ ...target, selected: [c, d], controls: [a, b] }, original), [
    'selected',
    'controls',
  ]);
  assert.deepEqual(reuseConflicts({ ...target, slots: target.slots.toReversed() }, original), [
    'slots',
  ]);
  assert.deepEqual(
    reuseConflicts(
      { ...target, settings: { ...target.settings, permissions: 'changed' } },
      original,
    ),
    ['settings.permissions'],
  );
  assert.deepEqual(
    reuseConflicts(
      { ...target, decision: { scopeBasis: { extent: 'global', reason: '全局' } } },
      original,
    ),
    ['decision.scopeBasis'],
  );
});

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

test('事前决策和预算都绑定授权，错版及未登记的公式不发题', (t) => {
  const { dir, root, cli } = offlineBatch(t, 'tuning');
  const path = join(dir, 'plan.json');
  const original = JSON.parse(fs.readFileSync(path));
  for (const bad of [
    { formula: { kind: 'custom' } },
    { claim: '' },
    { mode: 'decide' },
    { scopeBasis: ' ' },
    { estimateBasis: '' },
  ]) {
    fs.writeFileSync(
      path,
      JSON.stringify({ ...original, decision: { ...original.decision, ...bad } }),
    );
    assert.throws(() => cli('--prepare'), /公式|主张|提前否决/);
    assert(!fs.existsSync(join(dir, 'registration.json')));
  }
  fs.writeFileSync(path, JSON.stringify(original));
  const { registration } = cli('--prepare');
  const plan = readSeal(dir, 'registration');
  assert.equal(plan.execution, 'projects-v2');
  assert.deepEqual(plan.decision, original.decision);
  const changed = { ...plan, decision: { ...plan.decision, claim: '改了主张' } };
  assert.notEqual(fingerprint(changed), registration);
  seal(dir, 'authorization', {
    registration: fingerprint(changed),
    approved: true,
    evidence: '合成',
  });
  assert.throws(() => cli('--batch'), /没有对应整轮授权/);
  assert(!fs.existsSync(join(root, 'calls')));
});

test('正式三版预检覆盖四个项目及两个方向，材料漂移时不发题', (t) => {
  const { root, dir, cli } = offlineBatch(t, 'release');
  const prepared = cli('--prepare');
  assert.equal(prepared.slots, 72);
  assert.equal(prepared.budget.reserved.sessions, 144);
  const registration = readSeal(dir, 'registration');
  const report = cli('--report');
  assert.deepEqual(report.coverage, registration.coverage);
  assert.equal(report.coverage.length, 8);
  assert.equal(report.positions.length, 0);
  assert.equal(report.progress.subjects.planned, 72);
  assert.equal(report.progress.groups.planned, 24);
  assert.equal(report.outcome.qualityMet, null);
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

test('项目 CLI 生成丢锁时保留制包失败原因，只结算已发出的生成会话', async (t) => {
  const { root, dir, cli, waitFor } = offlineBatch(t, 'tuning', 'generation');
  fs.writeFileSync(join(root, 'drop-lock'), '');
  const { registration } = cli('--prepare');
  seal(dir, 'authorization', { approved: true, registration, evidence: '离线对照' });
  cli('--batch');
  const stopped = await waitFor('stopped');
  assert.match(stopped.stop.reason, /缺少依赖锁 package-lock\.json/);
  assert.equal(stopped.stop.settled, 1);
  const report = cli('--report');
  assert.equal(report.usage.fresh.sessions, 1);
  assert.equal(report.usage.fresh.tokens, 30);
  assert.equal(report.progress.verification.completed, 0);
  assert.deepEqual(report.interrupted, []);
  assert.equal(report.lowerBound, false);
  assert.throws(() => cli('--resume'), /恢复/);
  assert.equal(fs.readFileSync(join(root, 'calls'), 'utf8').trim().split('\n').length, 1);
});

test('项目 CLI 单侧评分已有必测缺证时停止，不发对侧或等待人工核验', async (t) => {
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
  const stopped = await waitFor('stopped');
  assert.equal(stopped.stop.position, 0);
  assert.equal(stopped.stop.settled, 2);
  assert.equal(stopped.stop.missing.length, 1);
  assert.equal(stopped.stop.missing[0].rule, 'UI-25');
  assert.deepEqual(stopped.stop.active, []);
  const report = cli('--report');
  assert.deepEqual(report.stop, stopped.stop);
  assert.equal(report.outcome.qualityMet, null);
  assert.equal(report.outcome.adopted, false);
  assert.equal(report.outcome.completed, false);
  assert.equal(report.usage.fresh.sessions, 2);
  assert.equal(report.coverage.length, 1);
  assert.equal(report.coverage[0].expected.length, 16);
  assert.deepEqual(
    report.positions.map((p) => p.position),
    [0],
  );
  assert.deepEqual(report.positions[0].missing, stopped.stop.missing);
  assert.equal(report.progress.subjects.planned, 2);
  assert.equal(report.progress.groups.completed, 0);
  assert.equal(readSeal(join(dir, 'score-0'), 'results').issues.length, 2);
  assert.deepEqual(
    JSON.parse(fs.readFileSync(join(dir, 'verification-0-0/verification.json'))).answer,
    findings,
  );
  assert(!fs.existsSync(join(dir, 'slot-1')));
  assert.throws(() => cli('--resume'), /恢复/);
  assert.equal(fs.readFileSync(join(root, 'calls'), 'utf8').trim().split('\n').length, 2);
});

function missThenHit(root) {
  // 第一份空答复核后才给管理端提供发现，版本先后由种子确定。
  const finding = {
    reason: '全局样式只供人员页使用',
    locations: ['src/theme.css:39', 'src/theme.css:45', 'src/pages/staff/Staff.tsx:33'],
  };
  fs.appendFileSync(
    join(root, 'verify.cjs'),
    `
    if (!packet.answer.length) fs.writeFileSync(__dirname+'/findings',JSON.stringify(${JSON.stringify([finding])}));
    else fs.writeFileSync(process.argv[2],'0|match|R1|'+packet.answer[0].locations.join(',')+'|样式归属|单一消费者|维护分散|不含共享主题|-|-');
  `,
  );
}

test('仅求决定时首对确认退步就停派，保留未测与原耗，不等待首组放行', async (t) => {
  const { root, dir, cli, waitFor } = offlineBatch(t, 'candidate');
  missThenHit(root);
  const { registration } = cli('--prepare');
  seal(dir, 'authorization', { registration, approved: true, evidence: '仅离线模拟' });
  cli('--batch');
  const stopped = await waitFor('stopped');
  const report = cli('--report');
  assert.match(stopped.stop.reason, /UI-25.*HIT → MISS/);
  assert.equal(report.decision.rejection, stopped.stop.reason);
  assert.equal(report.outcome.completed, false);
  assert.equal(report.outcome.qualityMet, false);
  assert.equal(report.outcome.goalMet, false);
  assert.equal(report.decision.eligibleForAdoption, false);
  assert.equal(report.usage.fresh.sessions, 4);
  assert.equal(report.humanSeconds, null);
  assert.equal(report.progress.groups.planned, 6);
  assert(!fs.existsSync(join(dir, 'slot-2')));
  assert.throws(() => cli('--resume'), /恢复/);
});

test('固定时点快照只记保持，其他例外前提未证时仍暂停，恢复不改判或重发', async (t) => {
  const { root, dir, cli, waitFor } = offlineBatch(t, 'candidate', 'generation');
  const file = join(dir, 'plan.json');
  const plan = JSON.parse(fs.readFileSync(file));
  plan.decision.mode = 'observe';
  fs.writeFileSync(file, JSON.stringify(plan));
  fs.appendFileSync(
    join(root, 'verify.cjs'),
    `
    if (!packet.answer) fs.writeFileSync(process.argv[2], packet.tasks.map(t =>
      t.id + '|PASS|' + (t.rule === 'MOD-23' ? 'SNAPSHOT' : t.rule === 'MOD-08' ? 'EXCEPTION' : 'DIRECT') +
      '|src/channels.ts:1|src/main.tsx:2|模拟定义|模拟影响|模拟反证').join('\\n'));
  `,
  );
  const { registration } = cli('--prepare');
  seal(dir, 'authorization', { registration, approved: true, evidence: '离线配对' });
  cli('--batch');
  const first = await waitFor('checking');
  cli('--resume', '--checked', first.firstGroup, '1', '首组审查原件已核');
  const paused = await waitFor('paused');
  assert.match(paused.reason, /MOD-08.*前提/);
  assert.equal(paused.closed, false);
  const report = cli('--report');
  assert.equal(report.usage.fresh.sessions, 8);
  const generated = report.comparisons[0].pairs.find((p) => p.direction === 'generation');
  assert.deepEqual(
    generated.changes.filter((r) => r.rule === 'MOD-23').map((r) => [r.status, r.reason]),
    [
      ['保持', 'EXEMPT'],
      ['保持', 'EXEMPT'],
    ],
  );
  assert.equal(report.decision.rejection, undefined);
  assert.equal(report.outcome.goalMet, null);
  assert(!fs.existsSync(join(dir, 'slot-4')));
  cli('--resume');
  const second = await waitFor('paused');
  assert.match(second.reason, /generation\/2.*MOD-08/);
  assert.equal(cli('--report').usage.fresh.sessions, 12);
  assert.equal(fs.readFileSync(join(root, 'calls'), 'utf8').trim().split('\n').length, 12);
});

test('复核只复写结论时不把原命中当作有效退步依据', async (t) => {
  const { root, dir, cli, waitFor } = offlineBatch(t, 'candidate');
  missThenHit(root);
  fs.appendFileSync(
    join(root, 'verify.cjs'),
    `
    if (packet.answer.length) fs.writeFileSync(process.argv[2],
      '0|match|R1|' + packet.answer[0].locations.join(',') + '|match|match|match|match|-|-');
  `,
  );
  const { registration } = cli('--prepare');
  seal(dir, 'authorization', { registration, approved: true, evidence: '模拟占位意见' });
  cli('--batch');
  const stopped = await waitFor('stopped');
  assert.match(stopped.stop.reason, /必测缺证/);
  const report = cli('--report');
  assert.equal(readSeal(join(dir, 'score-1'), 'results').rows[0].status, 'UNKNOWN');
  assert.equal(report.comparisons[0].pairs[0].changes[0].status, '未决');
  assert.equal(report.decision.rejection, undefined);
  assert.equal(report.outcome.goalMet, null);
});

test('候选一次改善、两次达标保持，首组不会提前通过，完成后仍须维护者采纳', async (t) => {
  const { root, dir, cli, waitFor } = offlineBatch(t, 'candidate');
  const file = join(dir, 'plan.json');
  const input = JSON.parse(fs.readFileSync(file));
  input.seed = '04'.repeat(32);
  fs.writeFileSync(file, JSON.stringify(input));
  missThenHit(root);
  const { registration } = cli('--prepare');
  seal(dir, 'authorization', { registration, approved: true, evidence: '模拟三轮' });
  cli('--batch');
  const first = await waitFor('checking');
  assert.equal(cli('--report').outcome.goalMet, null);
  cli('--resume', '--checked', first.firstGroup, '1', '已核模拟原件');
  await waitFor('complete');
  const report = cli('--report');
  assert.equal(report.usage.fresh.sessions, 24);
  assert.deepEqual(report.decision.targets[0].improved, [1]);
  assert.equal(report.outcome.goalMet, true);
  assert.equal(report.decision.eligibleForAdoption, true);
  assert.equal(report.outcome.adopted, false);
});

test('项目 CLI 从 HIT 到 MISS 仍否决，迁移计量副本不改变原比较与费用', async (t) => {
  const { root, dir, cli, waitFor } = offlineBatch(t, 'tuning');
  const path = join(dir, 'plan.json');
  const input = JSON.parse(fs.readFileSync(path));
  input.reuse = { allowReference: true, newSamplesOnly: true };
  const { measurement, path: file, marked, plain, receipt } = readingFixture(root);
  input.measurement = measurement;
  for (const [group, product] of Object.entries(input.products)) {
    const plugin = join(product.client, 'plugins/cache/praxis/praxis', product.version);
    const text = group === 'stable' ? marked : plain;
    fs.mkdirSync(join(plugin, 'references/guidance'), { recursive: true });
    fs.writeFileSync(join(plugin, file), text);
    fs.writeFileSync(join(plugin, 'reading.jsonl'), receipt(text));
    product.digest = scan(plugin).digest;
    product.source = join(root, group + '-copy');
    fs.cpSync(plugin, product.source, { recursive: true });
  }
  fs.writeFileSync(path, JSON.stringify(input));
  missThenHit(root);
  const { registration } = cli('--prepare');
  assert.equal(readSeal(dir, 'registration').slots[0].group, 'candidate');
  seal(dir, 'authorization', { registration, approved: true, evidence: '离线对照' });
  cli('--batch');
  const first = await waitFor('checking');
  cli('--resume', '--checked', first.firstGroup, '1', '模拟核验');
  await waitFor('complete');
  const report = cli('--report');
  assert.equal(report.usage.fresh.sessions, 4);
  assert.equal(report.comparisons[0].pairs[0].changes[0].reason, 'HIT → MISS');
  assert.equal(report.outcome.qualityMet, false);
  assert.equal(report.outcome.adopted, false);
  assert.equal(report.outcome.goalMet, null);
  assert.equal(report.decision.eligibleForAdoption, false);
  assert.equal(report.contrasts[0].guidance.shared.length, 1);
  const source = readSeal(dir, 'registration');
  const recipient = offlineBatch(t, 'tuning');
  fs.copyFileSync(join(root, 'python3'), join(recipient.root, 'python3'));
  input.reuse = {
    allowReference: false,
    newSamplesOnly: false,
    source: { batch: source.batch, registration },
  };
  const stable = input.products.stable;
  const moved = join(root, 'moved');
  fs.renameSync(stable.source, moved);
  stable.source = moved;
  fs.writeFileSync(join(recipient.dir, 'plan.json'), JSON.stringify(input));
  recipient.cli('--prepare');
  const before = scan(dir).digest;
  const historic = recipient.cli('--reuse');
  assert.equal(historic.eligible, true, JSON.stringify(historic.conflicts ?? historic.blockers));
  assert.equal(historic.additionalSessions, 0);
  assert.deepEqual(historic.originalOutcome, report.outcome);
  assert.deepEqual(historic.originalUsage, report.usage);
  assert.deepEqual(historic.contrasts, report.contrasts);
  assert.deepEqual(historic.comparisons, report.comparisons);
  assert.deepEqual(historic.blockers, report.blockers);
  for (const key of ['client', 'digest', 'version']) {
    const target = readSeal(recipient.dir, 'registration');
    target.products.stable[key] += 'changed';
    assert.deepEqual(reuseConflicts(target, source), ['products']);
  }
  fs.appendFileSync(join(stable.source, file), 'changed');
  assert.throws(() => recipient.cli('--reuse'), /计量包/);
  fs.renameSync(stable.source, stable.source + '-missing');
  assert.throws(() => recipient.cli('--reuse'), /ENOENT/);
  assert.equal(scan(dir).digest, before);
});

test('项目 CLI 有效空答可记漏报，完成两版审查、各自盲核、人工核验和原件复算', async (t) => {
  const { root, dir, cli, waitFor } = offlineBatch(t, 'tuning');
  const path = join(dir, 'plan.json');
  const input = JSON.parse(fs.readFileSync(path));
  input.reuse = { allowReference: true, newSamplesOnly: true };
  fs.writeFileSync(path, JSON.stringify(input));
  const prepared = cli('--prepare');
  seal(dir, 'authorization', {
    registration: prepared.registration,
    approved: true,
    evidence: '离线核对',
  });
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
  assert.equal(report.outcome.qualityMet, true);
  assert.equal(report.outcome.goalMet, null);
  assert.equal(report.coverage.length, 1);
  assert.deepEqual(report.coverage[0].conditional, ['MOD-21']);
  assert(!report.comparisons[0].pairs[0].changes.some((row) => row.rule === 'MOD-21'));
  assert.equal(report.outcome.adopted, false);
  assert.equal(report.humanSeconds, 3);
  assert.equal(report.usage.fresh.sessions, 4);
  assert.equal(report.comparisons.length, 1);
  assert.equal(report.comparisons[0].baseline[0].counts.UNKNOWN, 0);
  assert(report.comparisons[0].baseline[0].counts.MISS > 0);
  assert.deepEqual(report.contrasts[0].uncachedInput, { stable: 19, candidate: 19 });
  for (const position of [0, 1]) {
    const packet = join(dir, 'verification-' + position + '-0', 'verification.json');
    assert.deepEqual(JSON.parse(fs.readFileSync(packet)).answer, []);
    const result = readSeal(join(dir, 'score-' + position), 'results');
    assert.equal(result.rows.filter((row) => row.status === 'UNKNOWN').length, 0);
    assert.equal(result.issues.length, 0);
  }
  assert(fs.existsSync(join(dir, 'report.md')));
  const before = scan(dir).digest;
  assert.throws(() => cli('--resume'), /恢复/);
  const source = readSeal(dir, 'registration');
  const recipient = offlineBatch(t, 'tuning');
  const reuse = {
    allowReference: false,
    newSamplesOnly: false,
    source: { batch: source.batch, registration: prepared.registration },
  };
  const decision = { ...input.decision, estimateBasis: '相同估算，补充了来源说明' };
  fs.writeFileSync(
    join(recipient.dir, 'plan.json'),
    JSON.stringify({ ...input, handoff: recipient.handoff.batch, decision, reuse }),
  );
  // 只有原比较的只读回查不需要目标客户端或新授权。
  const agent = join(recipient.root, 'codex');
  fs.renameSync(agent, agent + '.disabled');
  const untouched = scan(recipient.dir).digest;
  const prior = recipient.cli('--reuse');
  assert.equal(prior.eligible, null);
  assert.deepEqual(prior.contrasts, report.contrasts);
  assert.equal(prior.additionalSessions, 0);
  assert.equal(scan(recipient.dir).digest, untouched);
  fs.renameSync(agent + '.disabled', agent);
  recipient.cli('--prepare');
  const target = readSeal(recipient.dir, 'registration');
  assert(!fs.existsSync(join(recipient.dir, 'authorization.json')));
  const targetBefore = scan(recipient.dir).digest;
  assert.notEqual(target.handoff, source.handoff);
  const historic = recipient.cli('--reuse');
  assert.deepEqual(recipient.cli('--reuse'), historic);
  assert.equal(scan(recipient.dir).digest, targetBefore);
  assert.throws(() => recipient.cli('--batch'), /授权|authorization/);
  assert(!fs.existsSync(join(recipient.root, 'calls')));
  assert.equal(historic.eligible, true);
  assert.deepEqual(historic.contrasts, report.contrasts);
  assert.equal(historic.originalOutcome.qualityMet, true);
  assert.equal(historic.originalOutcome.adopted, false);
  assert.deepEqual(historic.blockers, report.blockers);
  assert.deepEqual(historic.blockers, []);
  assert.equal(historic.additionalSessions, 0);
  assert.equal(historic.originalUsage.fresh.sessions, 4);
  for (const key of ['claim', 'formula', 'mode']) {
    assert(
      reuseConflicts({ ...target, decision: { ...decision, [key]: 'changed' } }, source).includes(
        'decision.' + key,
      ),
    );
  }
  assert.throws(
    () => validateReuse({ ...target, reuse: { ...target.reuse, newSamplesOnly: true } }),
    /新样本/,
  );
  assert.throws(
    () =>
      validateReuse({
        ...target,
        reuse: { ...target.reuse, source: { ...target.reuse.source, position: 0 } },
      }),
    /完整登记/,
  );
  assert(reuseConflicts({ ...target, slots: target.slots.slice(0, 1) }, source).includes('slots'));
  assert(
    reuseConflicts(
      { ...target, settings: { ...source.settings, model: 'other' } },
      source,
    ).includes('settings.model'),
  );
  assert(reuseConflicts(target, { ...source, reuse: undefined }).includes('原批未允许引用'));
  assert(
    reuseConflicts(target, { ...source, coverage: undefined }).includes('原批缺少冻结责任清单'),
  );
  assert.equal(scan(dir).digest, before);
  const calls = fs.readFileSync(join(root, 'calls'), 'utf8').trim().split('\n');
  assert.equal(calls.length, 4);
  assert.equal(new Set(calls).size, 4);
  const cutoff = join(dir, 'stop.json');
  fs.writeFileSync(cutoff, '{}');
  assert.throws(() => recipient.cli('--reuse'), /已停派/);
  fs.renameSync(cutoff, join(dir, 'test-stop.json'));
  const material = join(recipient.handoff.dir, 'source-criteria.json');
  const original = fs.readFileSync(material);
  fs.appendFileSync(material, ' ');
  assert.throws(() => recipient.cli('--reuse'), /封存摘要/);
  fs.writeFileSync(material, original);
  fs.appendFileSync(join(dir, 'slot-0/answer.txt'), 'tampered');
  assert.throws(() => recipient.cli('--reuse'), /凭证不全/);
  fs.renameSync(join(dir, 'authorization.json'), join(dir, 'removed-authorization.json'));
  assert.throws(() => recipient.cli('--reuse'), /authorization/);
  fs.appendFileSync(join(recipient.dir, 'registration.json'), ' ');
  assert.throws(() => recipient.cli('--reuse'), /封存摘要/);
});
