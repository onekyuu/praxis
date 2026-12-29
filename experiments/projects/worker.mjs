import assert from 'node:assert/strict';
import { basename } from 'node:path';
import { readBatch, readSeal } from '../evaluators/source/batch.mjs';
import { inside } from '../evaluators/source/snapshot.mjs';
import { batchBudget } from './budget.mjs';
import { checkpoint, taskDirectory } from './checkpoint.mjs';
import { sessionOptions, verifyRegistration } from './registration.mjs';
import { recoverSession, runPosition, verifyPosition } from './session.mjs';
import { runVerification, verifyVerification } from './verification.mjs';

export function receipt(dir, plan, task, recover = false) {
  const { position, role, ordinal } = task;
  const out = inside(dir, basename(taskDirectory(dir, task)));
  if (recover) recoverSession(out);
  const slot = plan.slots[position];
  let record;
  if (role === 'verification') {
    const subject = inside(dir, 'slot-' + position);
    record = verifyVerification(out, subject, plan, position, ordinal).record;
  } else {
    const stored = verifyPosition(out);
    assert.deepEqual(stored.binding.slot, slot, '受测位置不符');
    assert.deepEqual(stored.binding.settings, plan.settings, '运行条件变化');
    assert.deepEqual(
      stored.binding.product,
      slot.group === 'disabled' ? null : plan.products[slot.group],
      '产品身份变化',
    );
    assert.equal(stored.binding.identity, plan.settings.inputs[slot.project], '输入身份变化');
    record = stored.record;
  }
  assert.equal(record.role, role, '用量角色不符');
  return { ...record, position, ordinal, status: 'complete' };
}

// 子进程只接受调度器已经持久化的这一份领取，不从消息或批次目录加载实现。
if (import.meta.main && process.send) {
  process.once('message', async (batch) => {
    try {
      const dir = readBatch(batch);
      const plan = readSeal(dir, 'registration');
      verifyRegistration(dir, batch, plan);
      const state = checkpoint(dir, plan);
      const task = state.active.find(
        ({ worker }) => worker?.pid === process.pid && worker.id === process.argv[2],
      );
      assert(task, '没有当前工作进程的派发凭据');
      batchBudget(plan, readSeal(dir, 'authorization'), state.ledger);
      const { position, role, ordinal } = task;
      const options = sessionOptions(plan, plan.slots[position], taskDirectory(dir, task));
      if (role === 'verification') {
        const subject = inside(dir, 'slot-' + position);
        await runVerification({ ...options, subject, ordinal, position });
      } else await runPosition(options);
    } catch (error) {
      console.error(error.message);
      process.exitCode = 2;
    } finally {
      if (process.connected) process.disconnect();
    }
  });
}
