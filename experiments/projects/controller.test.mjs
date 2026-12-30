import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomInt, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { fingerprint } from '../evaluators/source/snapshot.mjs';
import { checkpoint, processState, publish, seal, status } from './checkpoint.mjs';
import { schedule } from './schedule.mjs';

const execute = promisify(execFile);
const projects = join(import.meta.dirname, '../runs/projects');

function fixture(t, purpose = 'tuning', concurrency = 1) {
  const batch = 'projects/' + randomInt(3000, 9900) + '-01-01-' + randomInt(100, 1000);
  fs.mkdirSync(projects, { recursive: true });
  const dir = join(projects, '..', batch);
  fs.mkdirSync(dir, { mode: 0o700 });
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const input = { purpose, seed: 'ca'.repeat(32), concurrency };
  if (purpose === 'tuning') input.selected = [{ project: 'admin-web', direction: 'generation' }];
  const slots = schedule(input);
  const cost = { seconds: 1, tokens: 30, uncachedInput: 15, toolEvents: 2 };
  const plan = {
    ...input,
    execution: 'projects-v2',
    decision: {
      claim: '调度',
      scopeBasis: '隔离夹具',
      estimateBasis: '模拟调用',
      mode: 'observe',
      formula: { kind: 'observation' },
    },
    batch,
    slots,
    products: { stable: {}, candidate: {} },
    settings: { timeout: 12, inputs: Object.fromEntries(slots.map((s) => [s.project, 'input'])) },
    budget: {
      limits: {
        sessions: 200,
        seconds: 200,
        tokens: 6000,
        uncachedInput: 3000,
        toolEvents: 400,
        humanSeconds: 20,
      },
      forecast: { generation: cost, review: cost, verification: cost },
      verification: 1,
      calibration: 0,
      setup: 0,
    },
  };
  seal(dir, 'registration', plan);
  seal(dir, 'authorization', {
    registration: fingerprint(plan),
    approved: true,
    evidence: '离线合成',
  });
  const file = (name) => join(dir, name);
  const read = () => checkpoint(dir, plan);
  const calls = () =>
    fs.existsSync(file('calls')) ? fs.readFileSync(file('calls'), 'utf8').trim().split('\n') : [];
  async function cli(mode, ...args) {
    const result = await execute(
      process.execPath,
      [
        ...(mode === '--batch' || mode === '--resume'
          ? ['--import', join(import.meta.dirname, 'controller-fixture.mjs')]
          : []),
        join(import.meta.dirname, 'run.mjs'),
        mode,
        batch,
        ...args,
      ],
      { timeout: 15000, env: { PATH: '/usr/bin:/bin', CODEX_HOME: dir } },
    );
    return JSON.parse(result.stdout);
  }
  async function waitFor(done, timeout = 12000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const state = read();
      if (state && done(state)) return state;
      await sleep(50);
    }
    const logs = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.log'))
      .map((name) => fs.readFileSync(file(name), 'utf8'));
    assert.fail(JSON.stringify({ state: read(), logs, calls: calls() }));
  }
  return { dir, plan, cli, file, read, calls, waitFor };
}

test('两个启动者、脱离观察、暂停及首组凭据只产生四次调用', async (t) => {
  const { file, cli, read, calls, waitFor } = fixture(t);
  fs.writeFileSync(file('wait-slot-0'), '');
  const results = await Promise.allSettled([cli('--batch'), cli('--batch')]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1, JSON.stringify(results));
  await waitFor(() => calls().length === 1);
  const view = await cli('--status');
  assert.equal(view.subjects.planned, 2);
  assert.equal(view.active[0].position, 0);
  assert.equal(view.reserved.sessions, 4);
  assert.equal((await cli('--pause')).phase, 'pausing');
  fs.unlinkSync(file('wait-slot-0'));
  await waitFor((s) => s.phase === 'paused');
  assert.deepEqual(calls(), ['slot-0']);
  await assert.rejects(cli('--batch'), /重新启动/);
  await cli('--resume');
  const state = await waitFor((s) => s.phase === 'checking');
  await assert.rejects(cli('--resume'), /核验首组/);
  await assert.rejects(cli('--resume', '--checked', 'wrong', '1', '已查'), /凭据/);
  await cli('--resume', '--checked', state.firstGroup, '1', '已查原件、隔离与成本');
  await waitFor((s) => s.phase === 'complete');
  assert.deepEqual(calls(), ['slot-0', 'verification-0-0', 'slot-1', 'verification-1-0']);
  assert.equal(read().ledger.humanSeconds, 1);
  const names = fs.readdirSync(file('.'));
  assert.equal((await cli('--report')).phase, 'complete');
  assert.deepEqual(fs.readdirSync(file('.')), names);
  await assert.rejects(cli('--resume'), /未终结/);
});

test('调度器退出后接管存活任务，补归档和评分不重发', async (t) => {
  const { file, cli, calls, waitFor } = fixture(t);
  for (const flag of ['wait-slot-0', 'recover-slot-0', 'offline-error'])
    fs.writeFileSync(file(flag), '');
  const { owner } = await cli('--batch');
  await waitFor(() => calls().length === 1);
  process.kill(owner.pid, 'SIGKILL');
  await waitFor(() => processState(owner) === 'exited');
  await cli('--resume');
  fs.unlinkSync(file('wait-slot-0'));
  const pending = await waitFor((s) => s.phase === 'interrupted');
  assert.equal(pending.ledger.entries.length, 2);
  assert.equal(pending.active.length, 0);
  fs.unlinkSync(file('offline-error'));
  await cli('--resume');
  const checked = await waitFor((s) => s.phase === 'checking');
  assert.equal(checked.ledger.entries.length, 4);
  assert.equal(new Set(calls()).size, 4);
  assert.equal(calls().length, 4);
});

test('受测与复核准备失败只暂停，修好后只补尚未发出的任务', async (t) => {
  const { file, cli, calls, waitFor } = fixture(t);
  const expected = ['slot-0', 'verification-0-0', 'slot-1', 'verification-1-0'];
  for (const key of expected.slice(0, 2)) fs.writeFileSync(file('broken-' + key), '');
  for (const [i, key] of expected.slice(0, 2).entries()) {
    await cli(i ? '--resume' : '--batch');
    const state = await waitFor((s) => s.phase === 'interrupted' && !s.owner);
    assert.equal(state.stop, undefined);
    assert.match(state.reason, /本地准备失败/);
    assert.deepEqual(calls(), expected.slice(0, i));
    assert.equal(state.ledger.entries.length, i);
    assert.equal(state.active.length, 0);
    fs.unlinkSync(file('broken-' + key));
  }
  await cli('--resume');
  const first = await waitFor((s) => s.phase === 'checking');
  assert.deepEqual(calls(), expected);
  assert.deepEqual(
    first.ledger.entries.map((row) => row.session),
    expected,
  );
});

test('归档和评分先后出错，反复恢复只处理本地步骤，不重调或重记账', async (t) => {
  const { cli, file, calls, waitFor } = fixture(t);
  for (const flag of ['recover-verification-0-0', 'archive-verification-0-0', 'broken-score'])
    fs.writeFileSync(file(flag), '');
  const pair = ['slot-0', 'verification-0-0'];
  for (const mode of ['--batch', '--resume']) {
    await cli(mode);
    const state = await waitFor((s) => s.phase === 'interrupted' && !s.owner);
    assert.match(state.reason, /归档失败/);
    assert.equal(state.active.length, 1);
    assert.equal(state.ledger.entries.length, 1);
    assert.deepEqual(calls(), pair);
  }
  fs.unlinkSync(file('archive-verification-0-0'));
  await cli('--resume');
  const settled = await waitFor((s) => s.phase === 'interrupted' && !s.owner);
  assert.match(settled.reason, /评分器异常/);
  assert.equal(settled.active.length, 0);
  assert.deepEqual(
    settled.ledger.entries.map((row) => row.session),
    pair,
  );
  assert.deepEqual(calls(), pair);
  fs.unlinkSync(file('broken-score'));
  await cli('--resume');
  const first = await waitFor((s) => s.phase === 'checking');
  assert.deepEqual(calls(), [...pair, 'slot-1', 'verification-1-0']);
  assert.deepEqual(first.ledger.entries.slice(0, 2), settled.ledger.entries);
  assert.equal(first.ledger.entries.length, 4);
});

test('会话中途退出保留真实下界，已停止的登记拒绝恢复', async (t) => {
  const { file, cli, calls, waitFor } = fixture(t);
  fs.writeFileSync(file('fail-verification-0-0'), '');
  await cli('--batch');
  const state = await waitFor((s) => s.phase === 'stopped');
  assert.equal(state.ledger.entries.at(-1).status, 'interrupted');
  const view = await cli('--status');
  assert.equal(view.spent.tokens, 27);
  assert(view.incomplete.includes('seconds'));
  assert.equal(view.groups.completed, 0);
  await assert.rejects(cli('--resume'), /未终结/);
  assert.equal(calls().length, 2);
});

test('已发出的调用丢失现场仍保留位置，不把缺测费用视为零', async (t) => {
  const { file, cli, calls, waitFor } = fixture(t);
  fs.writeFileSync(file('lost-site'), '');
  fs.writeFileSync(file('fail-slot-0'), '');
  await cli('--batch');
  const state = await waitFor((s) => s.phase === 'stopped');
  assert.equal(state.ledger.entries.length, 1);
  const [entry] = state.ledger.entries;
  assert.equal(entry.position, 0);
  assert.equal(entry.status, 'interrupted');
  const view = await cli('--status');
  assert.equal(view.spent.tokens, null);
  assert.equal(view.reserved.sessions, 4);
  assert(view.incomplete.includes('tokens'));
  assert.match(view.reason, /现场已丢失/);
  const report = await cli('--report');
  assert.equal(report.lowerBound, true);
  assert.deepEqual(report.interrupted, [entry]);
  assert.equal(report.outcome.completed, false);
  assert.deepEqual(calls(), ['slot-0']);
});

test('未发出的领取可继续，已发意图和进程身份不明不能重新发题', async (t) => {
  for (const intent of [false, true]) {
    const { dir, plan, cli, calls, waitFor } = fixture(t);
    const task = {
      position: 0,
      role: 'generation',
      ordinal: 0,
      startedAt: new Date().toISOString(),
    };
    if (intent) task.worker = { pid: 2147483647, id: randomUUID() };
    const state = {
      phase: 'running',
      revision: 0,
      scores: {},
      active: [task],
      startedAt: task.startedAt,
      ledger: {
        registration: fingerprint(plan),
        entries: [],
        humanSeconds: 0,
        firstPairChecked: false,
      },
    };
    publish(dir, state);
    fs.mkdirSync(join(dir, '.pending-crash'));
    await cli('--resume');
    await waitFor((s) => s.phase === (intent ? 'stopped' : 'checking'));
    assert.equal(calls().length, intent ? 0 : 4);
    assert.notEqual(processState({ pid: process.pid, id: randomUUID() }), 'exited');
  }
});

test('并发超支后停止派发，已启动的另一场必须结算', async (t) => {
  const { dir, cli, plan, file, waitFor, calls } = fixture(t, 'baseline', 2);
  await cli('--batch');
  const first = await waitFor((s) => s.phase === 'checking');
  const other = plan.slots.findIndex((slot, i) => i > 2 && slot.project !== plan.slots[2].project);
  fs.writeFileSync(file('over-slot-2'), '');
  fs.writeFileSync(file('wait-slot-2'), '');
  fs.writeFileSync(file('wait-slot-' + other), '');
  await cli('--resume', '--checked', first.firstGroup, '1', '已核对');
  await waitFor(() => calls().length === 6);
  fs.unlinkSync(file('wait-slot-2'));
  const stopped = await waitFor((s) => s.phase === 'draining' && calls().length === 6);
  assert.equal(stopped.active.length, 1);
  fs.unlinkSync(file('wait-slot-' + other));
  const final = await waitFor((s) => s.phase === 'stopped');
  assert.equal(calls().length, 6);
  assert.equal(status(dir, plan, final).spent.tokens, 6101);
  assert.match(final.reason, /超支/);
});

test('一场待补归档时另一场超支，永久停止优先，保留双方费用', async (t) => {
  const { cli, plan, file, waitFor, calls } = fixture(t, 'baseline', 2);
  await cli('--batch');
  const first = await waitFor((s) => s.phase === 'checking');
  const other = plan.slots.findIndex((slot, i) => i > 2 && slot.project !== plan.slots[2].project);
  for (const flag of [
    'wait-slot-2',
    'recover-slot-2',
    'archive-slot-2',
    'wait-slot-' + other,
    'over-slot-' + other,
  ])
    fs.writeFileSync(file(flag), '');
  await cli('--resume', '--checked', first.firstGroup, '1', '已核对');
  await waitFor(() => calls().length === 6);
  fs.unlinkSync(file('wait-slot-2'));
  await waitFor((s) => s.phase === 'interrupted' && s.active.length === 2);
  fs.unlinkSync(file('wait-slot-' + other));
  const final = await waitFor((s) => s.phase === 'stopped');
  assert.match(final.stop.reason, /超支/);
  assert.equal(final.ledger.entries.length, 6);
  assert.equal(final.ledger.entries.find((row) => row.position === 2).tokens, 7);
  assert.equal(final.active.length, 0);
  await assert.rejects(cli('--resume'), /未终结/);
  assert.equal(calls().length, 6);
});

test('评分已写出而快照未发布，恢复重建必测停止，不重发或重复收费', async (t) => {
  const { cli, file, waitFor, calls } = fixture(t);
  for (const name of ['missing-0', 'after-score']) fs.writeFileSync(file(name), '');
  await cli('--batch');
  const state = await waitFor((s) => s.phase === 'interrupted');
  assert.equal(state.ledger.entries.length, 2);
  assert.deepEqual(state.scores, {});
  assert(fs.existsSync(file('score-0/results.json')));
  fs.unlinkSync(file('missing-0'));
  await cli('--resume');
  const stopped = await waitFor((s) => s.phase === 'stopped');
  assert.equal(stopped.stop.position, 0);
  assert.equal(stopped.stop.missing[0].rule, 'TEST-01');
  assert.deepEqual(stopped.ledger.entries, state.ledger.entries);
  await assert.rejects(cli('--resume'), /未终结/);
  assert.deepEqual(calls(), ['slot-0', 'verification-0-0']);
});

test('暂停期间在途复核确认必测缺证，终止优先于暂停', async (t) => {
  const { cli, file, waitFor, calls } = fixture(t);
  fs.writeFileSync(file('missing-0'), '');
  fs.writeFileSync(file('wait-verification-0-0'), '');
  await cli('--batch');
  await waitFor(() => calls().length === 2);
  await cli('--pause');
  fs.unlinkSync(file('wait-verification-0-0'));
  const final = await waitFor((s) => s.phase === 'stopped');
  assert.equal(final.stop.position, 0);
  assert.equal(final.ledger.entries.length, 2);
  assert.equal(calls().length, 2);
});

test('领取后预检期间暂停，未发出的任务不收费，关闭授权后不可恢复', async (t) => {
  const { cli, file, waitFor, calls, dir } = fixture(t);
  fs.writeFileSync(file('prepare-slot-0'), '');
  await cli('--batch');
  await waitFor(() => fs.existsSync(file('slot-0')));
  await cli('--pause');
  fs.unlinkSync(file('prepare-slot-0'));
  const paused = await waitFor((s) => s.phase === 'paused');
  assert.deepEqual(calls(), []);
  assert.equal(paused.ledger.entries.length, 0);
  fs.mkdirSync(file('closed'));
  fs.copyFileSync(file('authorization.json'), file('closed/authorization.json'));
  await assert.rejects(cli('--resume'), /关闭授权/);
  fs.renameSync(file('closed'), file('original-closed'));
  seal(dir, 'stop', { status: 'stopped' });
  assert.equal((await cli('--status')).closed, true);
  await assert.rejects(cli('--resume'), /停止凭证/);
  assert.deepEqual(calls(), []);
});

test('评分已落盘且未发布时，另一工作进程完成预检也不能发题', async (t) => {
  const { cli, file, waitFor, calls, plan, dir } = fixture(t, 'baseline', 2);
  await cli('--batch');
  const first = await waitFor((s) => s.phase === 'checking');
  const other = plan.slots.findIndex((slot, i) => i > 2 && slot.project !== plan.slots[2].project);
  const preparing = 'prepare-slot-' + other;
  for (const name of ['missing-2', 'hold-score', preparing]) fs.writeFileSync(file(name), '');
  await cli('--resume', '--checked', first.firstGroup, '1', '已核对');
  await waitFor(
    () => fs.existsSync(file('score-2/results.sha256')) && fs.existsSync(file('slot-' + other)),
  );
  fs.unlinkSync(file(preparing));
  await waitFor(() =>
    fs.readdirSync(dir).some((name) => name.startsWith('unissued-') && name.endsWith('.sha256')),
  );
  fs.unlinkSync(file('hold-score'));
  const stopped = await waitFor((s) => s.phase === 'stopped');
  assert.equal(stopped.stop.position, 2);
  assert.equal(stopped.ledger.entries.length, 6);
  assert.equal(calls().length, 6);
  assert(!calls().includes('slot-' + other));
});

test('并发评分缺证禁止新领取，停止前已启动的另一场只收尾', async (t) => {
  const { cli, file, waitFor, calls, plan } = fixture(t, 'baseline', 2);
  await cli('--batch');
  const first = await waitFor((s) => s.phase === 'checking');
  const other = plan.slots.findIndex((slot, i) => i > 2 && slot.project !== plan.slots[2].project);
  fs.writeFileSync(file('missing-2'), '');
  fs.writeFileSync(file('wait-slot-' + other), '');
  fs.writeFileSync(file('wait-slot-2'), '');
  await cli('--resume', '--checked', first.firstGroup, '1', '已核对');
  await waitFor(() => calls().length === 6);
  fs.unlinkSync(file('wait-slot-2'));
  const pending = await waitFor((s) => s.phase === 'draining');
  assert.equal(pending.stop.position, 2);
  assert.equal(pending.stop.settled, 6);
  assert.deepEqual(
    pending.stop.active.map((x) => x.position),
    [other],
  );
  fs.unlinkSync(file('wait-slot-' + other));
  const final = await waitFor((s) => s.phase === 'stopped');
  assert.deepEqual(final.stop, pending.stop);
  assert.equal(final.ledger.entries.length, 7);
  assert.equal(calls().length, 7);
  assert.equal(final.ledger.entries.at(-1).position, other);
  assert.equal((await cli('--status')).spent.tokens, 140);
});

test('首组核验凭据不允许覆盖授权变更', async (t) => {
  const { dir, cli, file, waitFor, calls, plan } = fixture(t);
  await cli('--batch');
  const first = await waitFor((s) => s.phase === 'checking');
  for (const ext of ['json', 'sha256'])
    fs.renameSync(file('authorization.' + ext), file('old.' + ext));
  seal(dir, 'authorization', {
    registration: fingerprint(plan),
    approved: true,
    evidence: '已替换',
  });
  await assert.rejects(
    cli('--resume', '--checked', first.firstGroup, '1', '模拟已检查'),
    /授权凭据已变化/,
  );
  assert.equal(calls().length, 4);
});

test('串行与两个项目实际重叠执行同一个 48+48 排程，结果按位置一致', async (t) => {
  async function run(concurrency) {
    const { dir, plan, file, cli, waitFor, calls } = fixture(t, 'baseline', concurrency);
    await cli('--batch');
    const first = await waitFor((s) => s.phase === 'checking');
    assert.equal(calls().length, 4);
    if (concurrency === 2) {
      for (let i = 2; i < 16; i++) fs.writeFileSync(file('wait-slot-' + i), '');
    }
    await cli('--resume', '--checked', first.firstGroup, '1', '已核对');
    if (concurrency === 2) {
      const overlap = await waitFor((s) => s.active.length === 2 && calls().length === 6);
      const [a, b] = overlap.active.map((task) => task.position);
      assert.notEqual(plan.slots[a].project, plan.slots[b].project);
      fs.unlinkSync(file('wait-slot-' + b));
      const advanced = await waitFor((s) => s.ledger.entries.length > 4);
      assert.equal(advanced.ledger.entries[4].position, b);
      for (let i = 2; i < 16; i++) if (i !== b) fs.unlinkSync(file('wait-slot-' + i));
    }
    const final = await waitFor((s) => s.phase === 'complete', 90000);
    assert.equal(calls().length, 96);
    assert.equal(new Set(calls()).size, 96);
    const view = status(dir, plan, final);
    assert.equal(view.groups.completed, 24);
    assert.equal(view.spent.tokens, 1920);
    assert.equal(view.reserved.sessions, 0);
    return {
      scores: final.scores,
      entries: final.ledger.entries.sort((a, b) => a.session.localeCompare(b.session)),
    };
  }
  const [serial, parallel] = await Promise.all([run(1), run(2)]);
  assert.deepEqual(serial, parallel);
});
