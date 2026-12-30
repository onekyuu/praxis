// 仅由离线子进程测试通过 --import 安装。保留调度、预算、文件、进程与 CLI 的真实路径。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { readSeal } from '../evaluators/source/batch.mjs';
import { seal } from './checkpoint.mjs';
import { scoreDecision } from './decision.mjs';
export { verificationReferences } from './verification.mjs';
// 此夹具只模拟领取和结算，没有封存的两侧源码。真实配对由 runner.test 覆盖。
export function pairStop() {}

registerHooks({
  resolve(name, context, next) {
    if (
      ['./registration.mjs', './verification.mjs', './session.mjs', './report.mjs'].includes(
        name,
      ) &&
      context.parentURL?.startsWith(new URL('./', import.meta.url).href)
    )
      return { shortCircuit: true, url: import.meta.url };
    return next(name, context);
  },
});

export function verifyRegistration(dir, batch, plan) {
  assert.equal(plan.batch, batch);
  assert.deepEqual(readSeal(dir, 'registration'), plan);
}
export { verifyRegistration as recheck };

export function prepare() {
  assert.fail('调度测试仅使用合成的冻结登记');
}
export { prepare as inspectScope };

export function sessionOptions(plan, slot, out) {
  return { plan, slot, out };
}

export async function runPosition({ plan, slot, out, beforeInvoke }) {
  const dir = dirname(out);
  const key = basename(out);
  const role = key.startsWith('slot-') ? slot.direction : 'verification';
  fs.mkdirSync(out);
  for (let i = 0; fs.existsSync(join(dir, 'prepare-' + key)); i++) {
    assert(i < 1500, '等待模拟预检超时');
    await sleep(20);
  }
  if (fs.existsSync(join(dir, 'broken-' + key))) throw new Error('本地准备失败');
  if (beforeInvoke && !beforeInvoke()) return;
  fs.appendFileSync(join(dir, 'calls'), key + '\n');
  for (let i = 0; fs.existsSync(join(dir, 'wait-' + key)); i++) {
    assert(i < 1500, '等待离线工作进程超时');
    await sleep(20);
  }
  if (fs.existsSync(join(dir, 'fail-' + key))) process.exit(31);
  const record = {
    role,
    session: key,
    seconds: 0.5,
    tokens: 20,
    uncachedInput: 10,
    toolEvents: 2,
    reused: false,
  };
  if (fs.existsSync(join(dir, 'over-' + key))) record.tokens = 6001;
  const binding = {
    slot,
    settings: plan.settings,
    product: plan.products[slot.group] ?? null,
    identity: plan.settings.inputs[slot.project],
  };
  seal(out, 'result', { record, binding });
  if (!fs.existsSync(join(dir, 'recover-' + key)))
    fs.writeFileSync(join(out, 'seal.sha256'), 'done');
}

export { runPosition as runVerification };
export function verifyPosition(out) {
  assert(fs.existsSync(join(out, 'seal.sha256')));
  return readSeal(out, 'result');
}
export { verifyPosition as verifyVerification };

export function recoverSession(out) {
  if (fs.existsSync(join(out, 'seal.sha256'))) return verifyPosition(out);
  readSeal(out, 'result');
  if (fs.existsSync(join(dirname(out), 'archive-' + basename(out))))
    throw Object.assign(new Error('本地归档失败'), { recoverable: true });
  fs.writeFileSync(join(out, 'seal.sha256'), 'done', { flag: 'wx' });
}

export function partialUsage(out) {
  if (fs.existsSync(join(dirname(out), 'lost-site'))) throw new Error('现场已丢失');
  return { session: basename(out), tokens: 7 };
}

export async function scorePosition(dir, plan, position) {
  if (fs.existsSync(join(dir, 'broken-score'))) throw new Error('评分器异常');
  if (fs.existsSync(join(dir, 'offline-error')))
    throw Object.assign(new Error('评分暂时无法落盘'), { code: 'EIO' });
  const score = join(dir, 'score-' + position);
  if (fs.existsSync(join(dir, 'missing-' + position)) && !fs.existsSync(score)) {
    const row = { rule: 'TEST-01', responsibility: '独立预期' };
    fs.mkdirSync(score);
    seal(score, 'results', {
      direction: 'generation',
      rules: { 'TEST-01': '测试' },
      expected: [row],
      rows: [{ ...row, status: 'UNKNOWN' }],
    });
    for (let i = 0; fs.existsSync(join(dir, 'hold-score')); i++) {
      assert(i < 750, '等待评分发布超时');
      await sleep(20);
    }
    if (fs.existsSync(join(dir, 'after-score')))
      throw Object.assign(new Error('模拟评分后快照前中断'), { code: 'EIO' });
  }
  if (fs.existsSync(score)) return scoreDecision(readSeal(score, 'results'), 'offline');
  return { project: plan.slots[position].project, position };
}

export function batchReport(dir, plan, state) {
  return { phase: state.phase, scores: state.scores };
}
