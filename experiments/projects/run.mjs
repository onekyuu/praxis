import assert from 'node:assert/strict';
import { readBatch, readSeal } from '../evaluators/source/batch.mjs';
import { fingerprint } from '../evaluators/source/snapshot.mjs';
import { executionVersion } from './decision.mjs';
import { readCalibration } from './calibration.mjs';
import { checkpoint, closed, status } from './checkpoint.mjs';
import { pause, start } from './controller.mjs';
import { prepare } from './registration.mjs';
import { preflight } from './preflight.mjs';
import { batchReport } from './report.mjs';
import { referenceReport } from './reuse.mjs';

export { checkProducts, preflight } from './preflight.mjs';

async function main([mode, batch, ...args]) {
  assert(
    !args.length || (mode === '--resume' && args.length === 4 && args[0] === '--checked'),
    '首组核验需要 --checked 依据指纹 人工秒数 核验说明',
  );
  if (mode === '--preflight') return preflight(batch ? readCalibration(batch) : null);
  assert(batch?.startsWith('projects/'), '须指定 projects/YYYY-MM-DD-NNN');
  const dir = readBatch(batch);
  if (mode === '--prepare') return prepare(dir, batch);
  if (mode === '--reuse') return referenceReport(dir, batch);
  const plan = readSeal(dir, 'registration');
  assert(mode !== '--run', '单场入口不能接管批次或旧格式登记');
  if (mode === '--status' || mode === '--report') {
    let state;
    if ([executionVersion, 'projects-v1'].includes(plan.execution)) {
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
    plan.execution === executionVersion && plan.batch === batch,
    '旧格式或异批登记只能查询或另存报告',
  );
  if (mode === '--pause') return pause(dir, plan);
  assert(['--batch', '--resume'].includes(mode), '未知操作');
  const state = checkpoint(dir, plan);
  assert(!closed(dir) || state?.phase === 'draining', '停止凭证或已关闭授权禁止恢复');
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
