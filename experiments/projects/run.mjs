import assert from 'node:assert/strict';
import fs from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { command } from '../native.mjs';
import { readBatch, readSeal } from '../evaluators/source/batch.mjs';
import { fingerprint, inside } from '../evaluators/source/snapshot.mjs';
import { evidenceVersion } from './review-evidence.mjs';
import { schedule } from './schedule.mjs';
import { runPosition, verifyPosition } from './session.mjs';
import { nextPosition } from './budget.mjs';
import { readCalibration } from './calibration.mjs';
import { checkpoint, status } from './checkpoint.mjs';
import { pause, start } from './controller.mjs';
import { inspectScope, prepare } from './registration.mjs';
import { preflight } from './preflight.mjs';
import { batchReport } from './report.mjs';

export { checkProducts, preflight } from './preflight.mjs';

async function run(dir, plan) {
  assert(
    !plan.execution && !fs.existsSync(join(dir, 'report.md')),
    '单场入口不能接管批次或已结案登记',
  );
  const slots = schedule(plan);
  assert.equal(plan.settings.evidenceVersion, evidenceVersion, '登记须绑定当前取证判据');
  const result = await inspectScope(plan, slots);
  assert.deepEqual(plan.settings.inputs, result.inputs, '题版不同');
  assert.equal(plan.settings.criteria, result.criteria, '判据变化');
  assert.deepEqual(plan.settings.analyzer, result.analyzer, '分析工具变化');
  assert.deepEqual(plan.slots, slots, '预登记顺序变化');
  const authorization = readSeal(dir, 'authorization');
  const ledger = readSeal(dir, 'ledger');
  const position = nextPosition(plan, authorization, ledger);
  const existing = fs
    .readdirSync(dir)
    .filter((name) => name.startsWith('slot-'))
    .sort();
  assert.deepEqual(
    existing,
    slots
      .slice(0, position)
      .map((_, i) => 'slot-' + i)
      .sort(),
    '账本与位置目录不符，保留中断现场',
  );
  for (const { position: i, status, ...usage } of ledger.entries) {
    if (!['generation', 'review'].includes(usage.role)) continue;
    const stored = verifyPosition(inside(dir, 'slot-' + i));
    assert.deepEqual(stored.binding.slot, slots[i], '位置绑定变化');
    assert.deepEqual(stored.binding.settings, plan.settings, '运行条件变化');
    const group = slots[i].group;
    assert.deepEqual(
      stored.binding.product,
      group === 'disabled' ? null : plan.products[group],
      '原件产品包不同',
    );
    assert.deepEqual(stored.record, usage, '账本与原始会话用量不同');
  }
  const slot = slots[position];
  const product = slot.group === 'disabled' ? null : plan.products[slot.group];
  const agent = fs.realpathSync(command('/usr/bin/which', ['codex']));
  const client = fs.realpathSync(process.env.CODEX_HOME || join(homedir(), '.codex'));
  return runPosition({
    slot,
    settings: plan.settings,
    agent,
    client,
    product,
    out: join(dir, 'slot-' + position),
  });
}

async function main([mode, batch, ...args]) {
  assert(
    !args.length || (mode === '--resume' && args.length === 4 && args[0] === '--checked'),
    '首组核验需要 --checked 依据指纹 人工秒数 核验说明',
  );
  if (mode === '--preflight') return preflight(batch ? readCalibration(batch) : null);
  assert(batch?.startsWith('projects/'), '须指定 projects/YYYY-MM-DD-NNN');
  const dir = readBatch(batch);
  if (mode === '--prepare') return prepare(dir, batch);
  const plan = readSeal(dir, 'registration');
  if (mode === '--run') return run(dir, plan);
  if (mode === '--status' || mode === '--report') {
    let state;
    if (plan.execution === 'projects-v1') {
      assert.equal(plan.batch, batch, '批次不符');
      state = checkpoint(dir, plan) ?? {
        phase: 'prepared',
        active: [],
        scores: {},
        ledger: { registration: fingerprint(plan), entries: [], humanSeconds: 0 },
      };
    } else {
      const ledger = readSeal(dir, 'ledger');
      assert.equal(ledger.registration, fingerprint(plan), '历史账本与登记不符');
      state = {
        phase: 'legacy',
        active: [],
        scores: {},
        ledger,
        reason: '历史原件只读，原报告和停止决定保留',
      };
    }
    return mode === '--status' ? status(dir, plan, state) : batchReport(dir, plan, state);
  }
  assert(
    plan.execution === 'projects-v1' && plan.batch === batch,
    '旧格式或异批登记只能查询或另存报告',
  );
  if (mode === '--pause') return pause(dir, plan);
  assert(['--batch', '--resume'].includes(mode), '未知操作');
  const state = checkpoint(dir, plan);
  if (mode === '--batch') assert(!state, '批次已有执行记录，禁止重新启动');
  else
    assert(
      state && !['complete', 'stopped'].includes(state.phase),
      '只允许恢复已启动且未终结的批次',
    );
  if (args.length) assert(args[2].trim(), '缺少人工核验秒数');
  const check = args.length
    ? { proof: args[1], seconds: Number(args[2]), evidence: args[3] }
    : undefined;
  return start(dir, { batch, mode, check });
}

if (import.meta.main) {
  try {
    console.log(JSON.stringify(await main(process.argv.slice(2)), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
