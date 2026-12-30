import assert from 'node:assert/strict';
import fs from 'node:fs';
import { basename, join } from 'node:path';
import { readBatch, readSeal } from '../evaluators/source/batch.mjs';
import { inside } from '../evaluators/source/snapshot.mjs';
import { checkpoint, checkDispatch, seal, taskDirectory } from './checkpoint.mjs';
import { pendingScores } from './dispatch.mjs';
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
      const state = checkpoint(dir, plan);
      const task = state.active.find(
        ({ worker }) => worker?.pid === process.pid && worker.id === process.argv[2],
      );
      assert(task, '没有当前工作进程的派发凭据');
      const { position, role, ordinal } = task;
      const unissued = 'unissued-' + task.worker.id;
      let preparing = true;
      // 隔离环境准备期间可能已经停派。仅调用前的凭证可证明未发出。
      const beforeInvoke = () => {
        const current = checkpoint(dir, plan);
        assert(
          current.active.some(
            (t) => t.worker?.id === task.worker.id && t.worker.pid === process.pid,
          ),
          '领取已失效',
        );
        try {
          checkDispatch(dir, plan, current);
        } catch (error) {
          seal(dir, unissued, { task, reason: error.message });
          return false;
        }
        if (
          current.phase === 'running' &&
          current.owner &&
          !pendingScores(plan, current).length &&
          !fs.existsSync(join(dir, 'pause-' + current.owner.id))
        ) {
          assert.equal(current.implementation, state.implementation, '执行工具变化');
          preparing = false;
          return true;
        }
        seal(dir, unissued, { task });
        return false;
      };
      try {
        verifyRegistration(dir, batch, plan, { implementation: state.implementation });
        const options = sessionOptions(plan, plan.slots[position], taskDirectory(dir, task));
        options.beforeInvoke = beforeInvoke;
        if (role === 'verification') {
          const subject = inside(dir, 'slot-' + position);
          await runVerification({ ...options, subject, ordinal, position });
        } else await runPosition(options);
      } catch (error) {
        if (!preparing) throw error;
        seal(dir, unissued, {
          task,
          reason: error.message || '调用准备失败',
          recoverable: !error.invalidMaterial,
        });
      }
    } catch (error) {
      console.error(error.message);
      process.exitCode = 2;
    } finally {
      if (process.connected) process.disconnect();
    }
  });
}
