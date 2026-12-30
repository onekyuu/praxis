import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { batchJSON, readBatch, readSeal } from '../evaluators/source/batch.mjs';
import { fingerprint } from '../evaluators/source/snapshot.mjs';
import { executionVersion, missingEvidence } from './decision.mjs';
import { recordCharge } from './budget.mjs';
import {
  checkpoint,
  checkDispatch,
  processState,
  publish,
  status,
  taskDirectory,
} from './checkpoint.mjs';
import { firstGroupSize, nextTask, pendingScores } from './dispatch.mjs';
import { recheck, verifyRegistration } from './registration.mjs';
import { batchReport, pairStop, scorePosition } from './report.mjs';
import { partialUsage } from './session.mjs';
import { receipt } from './worker.mjs';

const now = () => new Date().toISOString();
const pollMs = 150;
const workers = new Map();

export async function start(dir, request) {
  const id = randomUUID();
  const log = fs.openSync(join(dir, 'controller-' + id + '.log'), 'wx', 0o600);
  let child;
  try {
    child = fork(import.meta.filename, [id], {
      detached: true,
      stdio: ['ignore', log, log, 'ipc'],
    });
  } finally {
    fs.closeSync(log);
  }
  const accepted = new Promise((resolve, reject) => {
    child.once('message', (reply) =>
      reply.error ? reject(new Error(reply.error)) : resolve(reply),
    );
    child.once('error', reject);
    child.once('exit', () => reject(new Error('调度器启动失败，请核对本批日志 ' + id)));
  });
  child.send(request);
  child.unref();
  return accepted;
}

export async function pause(dir, plan) {
  const initial = checkpoint(dir, plan);
  assert(initial?.phase === 'running' && initial.owner, '当前批次没有可暂停的调度器');
  const marker = join(dir, 'pause-' + initial.owner.id);
  if (!fs.existsSync(marker)) fs.writeFileSync(marker, '', { flag: 'wx', mode: 0o600 });
  for (let i = 0; i < 50; i++) {
    const state = checkpoint(dir, plan);
    if (state.owner?.id !== initial.owner.id || state.phase !== 'running')
      return status(dir, plan, state);
    await sleep(pollMs);
  }
  throw new Error('暂停请求已送达，尚未收到确认，请查询状态');
}

function firstGroupProof(plan, state, check) {
  const count = firstGroupSize(plan);
  const scores = plan.slots.slice(0, count).map((_, i) => state.scores[i]);
  assert(scores.every(Boolean) && !state.active.length, '首组未完成');
  const proof = fingerprint([state.ledger.registration, state.ledger.entries, scores]);
  if (check) {
    assert.equal(check.proof, proof, '首组核验凭据不符');
    assert(
      check.evidence.trim() && Number.isFinite(check.seconds) && check.seconds >= 0,
      '缺少首组核验依据或人工用时',
    );
    state.ledger.firstPairChecked = true;
    state.ledger.humanSeconds += check.seconds;
    state.ledger.check = check;
    delete state.firstGroup;
  } else state.firstGroup = proof;
}

async function acquire(dir, plan, { batch, mode, check }) {
  assert(
    ['--batch', '--resume'].includes(mode) &&
      plan.execution === executionVersion &&
      plan.batch === batch,
    '不是已登记的新格式批次',
  );
  const previous = checkpoint(dir, plan);
  const state = previous ?? {
    revision: 0,
    startedAt: now(),
    scores: {},
    active: [],
    ledger: {
      registration: fingerprint(plan),
      entries: [],
      humanSeconds: 0,
      firstPairChecked: false,
    },
  };
  if (mode === '--batch') {
    assert(
      !previous &&
        !fs
          .readdirSync(dir)
          .some((name) => /^(slot-|verification-|score-|ledger\.|report\.)/.test(name)),
      '批次已有执行记录，禁止重新启动',
    );
  } else {
    assert(
      previous &&
        ['running', 'paused', 'pausing', 'checking', 'interrupted', 'draining'].includes(
          state.phase,
        ),
      '只允许恢复已启动且未终结的批次',
    );
    assert(
      ['absent', 'exited'].includes(processState(state.owner)),
      '原调度器仍存活或身份不明，请查询状态',
    );
  }
  if (state.stop) state.phase = 'draining';
  else stopForEvidence(state);
  if (state.phase !== 'draining') {
    state.authorization = checkDispatch(dir, plan, state);
    state.implementation = await recheck(dir, batch, plan, mode);
    for (const row of state.ledger.entries)
      assert.deepEqual(receipt(dir, plan, row), row, '账本与原始用量不同');
    for (const key of Object.keys(state.scores))
      assert.deepEqual(
        await scorePosition(dir, plan, Number(key)),
        state.scores[key],
        '已归档评分变化',
      );
    if (previous) checkPairs(dir, plan, state);
    if (state.phase === 'checking') {
      assert(check, '请先核验首组原件、实收、隔离与费用');
      firstGroupProof(plan, state, check);
    } else if (!state.stop) assert(!check, '当前不接受首组核验凭据');
    if (!state.stop && state.phase !== 'pausing') {
      checkDispatch(dir, plan, state);
      state.phase = 'running';
      delete state.reason;
    }
  }
  state.owner = { pid: process.pid, id: process.argv[2] };
  publish(dir, state);
  return state;
}

function launch(dir, plan, state, batch, next) {
  verifyRegistration(dir, batch, plan, { implementation: state.implementation });
  checkDispatch(dir, plan, state);
  assert(!fs.existsSync(taskDirectory(dir, next)), '已存在该位置的原件，不能重新发题');
  const task = { ...next, startedAt: now() };
  state.active.push(task);
  publish(dir, state);
  const id = randomUUID();
  const child = fork(new URL('./worker.mjs', import.meta.url), [id], {
    detached: true,
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  });
  child.on('error', (error) => console.error(id, error.message));
  workers.set(id, child);
  child.once('exit', () => workers.delete(id));
  try {
    assert(child.pid, '无法启动工作进程');
    task.worker = { pid: child.pid, id };
    // 只有持久化意图成功后，工作进程才能收到触发模型调用的消息。
    publish(dir, state);
    child.send(batch);
  } finally {
    child.disconnect();
    child.unref();
  }
}

function block(state, error, detail = {}) {
  state.phase = 'draining';
  if (state.stop) return;
  state.reason = error.message;
  state.stop = {
    at: now(),
    reason: state.reason,
    ...detail,
    settled: state.ledger.entries.length,
    active: state.active.map(({ position, role, ordinal }) => ({ position, role, ordinal })),
    scored: Object.keys(state.scores).map(Number),
  };
}

function interrupt(state, error) {
  if (state.stop) return;
  state.phase = 'interrupted';
  state.reason = error.message;
}

function stopForEvidence(state) {
  const gap = missingEvidence(state.scores);
  if (!gap) return;
  const rules = gap.missing.map((row) => row.rule).join('、');
  block(state, new Error('位置 ' + gap.position + ' 必测缺证 ' + rules), gap);
}

function collect(dir, plan, state, task, deferred) {
  if (!task.worker) {
    assert(!fs.existsSync(taskDirectory(dir, task)), '未发出的领取已有现场');
  } else {
    if (workers.has(task.worker.id)) return;
    const worker = processState(task.worker);
    if (worker === 'running' || worker === 'unknown') return;
    try {
      assert.equal(worker, 'exited', '工作进程身份不符');
      const marker = 'unissued-' + task.worker.id;
      if (fs.existsSync(join(dir, marker + '.json'))) {
        const proof = readSeal(dir, marker);
        assert.deepEqual(proof.task, task, '未发出凭据不符');
        const out = taskDirectory(dir, task);
        assert(
          ['site.json', 'native.pid', 'events.jsonl', 'exit.json', 'seal.sha256'].every(
            (name) => !fs.existsSync(join(out, name)),
          ),
          '未发出凭据与现场冲突',
        );
        if (fs.existsSync(out)) fs.renameSync(out, join(dir, marker));
        if (proof.reason) {
          if (proof.recoverable === true) interrupt(state, new Error(proof.reason));
          else block(state, new Error(proof.reason));
        }
      } else recordCharge(state.ledger, receipt(dir, plan, task, true));
    } catch (error) {
      if (error.code === 'SESSION_RUNNING') return;
      if (!state.stop && localFailure(error)) {
        // 保留原领取和预留。只在下一次显式接管时补归档，其余在途工作仍收尾。
        interrupt(state, error);
        deferred.add(task);
      } else {
        block(state, error);
        const { position, role, ordinal } = task;
        const partial = { position, role, ordinal, status: 'interrupted', reused: false };
        try {
          Object.assign(partial, partialUsage(taskDirectory(dir, task)));
          recordCharge(state.ledger, partial);
        } catch (conflict) {
          state.reason += '。用量待核实 ' + conflict.message;
          // 会话标识冲突或现场缺失时，仍要保留该位置和未结预留，不能重复归账。
          recordCharge(state.ledger, {
            position,
            role,
            ordinal,
            status: 'interrupted',
            reused: false,
          });
        }
      }
    }
  }
  if (state.stop || !deferred.has(task)) state.active.splice(state.active.indexOf(task), 1);
  if (state.phase !== 'draining') {
    try {
      checkDispatch(dir, plan, state);
    } catch (error) {
      block(state, error);
    }
  }
  publish(dir, state);
}

function checkPairs(dir, plan, state, position) {
  const result = pairStop(dir, plan, state, position);
  if (result?.stop)
    block(state, new Error(result.stop), position === undefined ? {} : { position });
  else if (result?.pause) {
    state.phase = 'pausing';
    state.reason = result.pause;
  }
}

async function scoreReady(dir, plan, state) {
  for (const position of pendingScores(plan, state)) {
    state.scores[position] = await scorePosition(dir, plan, position);
    stopForEvidence(state);
    if (!state.stop) checkPairs(dir, plan, state, position);
    publish(dir, state);
    if (state.stop) break;
  }
}

function localFailure(error) {
  return (
    error.recoverable === true ||
    ['EIO', 'ENOSPC', 'EROFS', 'EMFILE', 'ENFILE', 'EINTR'].includes(error.code)
  );
}

async function supervise(dir, plan, state, batch) {
  const pauseFile = join(dir, 'pause-' + state.owner.id);
  const deferred = new Set();
  while (true) {
    for (const task of [...state.active]) {
      if (state.stop || !deferred.has(task)) collect(dir, plan, state, task, deferred);
    }
    if (state.phase === 'running' && fs.existsSync(pauseFile)) {
      state.phase = 'pausing';
      publish(dir, state);
    }
    if (state.phase === 'running' || state.phase === 'pausing') {
      try {
        await scoreReady(dir, plan, state);
      } catch (error) {
        // 未产生判定时保留已结账本，修复后从本批原件重新计算。
        interrupt(state, error);
        publish(dir, state);
        continue;
      }
      if (state.stop) continue;
      try {
        if (state.phase === 'pausing') {
          if (!state.active.length) break;
          await sleep(pollMs);
          continue;
        }
        // 接管的工作进程或原生会话仍可能有未结消耗，先对账再开放新派发。
        const recovering = state.active.some(({ worker }) => worker && !workers.has(worker.id));
        const next = recovering ? null : nextTask(plan, state);
        if (next) {
          if (!fs.existsSync(pauseFile)) launch(dir, plan, state, batch, next);
          continue;
        }
        if (!state.active.length) {
          if (!state.ledger.firstPairChecked) {
            firstGroupProof(plan, state);
            state.phase = 'checking';
            state.reason = '请核验首组原件、实收、隔离与费用';
          } else {
            assert.equal(Object.keys(state.scores).length, plan.slots.length, '待结位置无法继续');
            state.phase = 'complete';
          }
        }
      } catch (error) {
        // 派发消息一定晚于工作进程身份落盘。
        if (localFailure(error) || state.active.some((task) => !task.worker))
          interrupt(state, error);
        else block(state, error);
        publish(dir, state);
      }
    }
    if (!state.active.length || (!state.stop && state.active.length === deferred.size)) break;
    await sleep(pollMs);
  }
  if (state.phase === 'pausing') state.phase = 'paused';
  if (state.phase === 'draining') state.phase = 'stopped';
  const owner = state.owner;
  delete state.owner;
  if (['complete', 'stopped'].includes(state.phase)) {
    state.endedAt = now();
    // 即使报告落盘失败，停止决定也不能丢失。--report 可随时只读复算。
    publish(dir, state);
    const report = await batchReport(dir, plan, state);
    const temp = join(dir, '.report-' + owner.id);
    fs.writeFileSync(temp, '# 完整项目实验报告\n\n```json\n' + batchJSON(report) + '```\n', {
      flag: 'wx',
      mode: 0o600,
    });
    fs.linkSync(temp, join(dir, 'report.md'));
    fs.unlinkSync(temp);
    return;
  }
  publish(dir, state);
}

if (import.meta.main && process.send) {
  process.once('message', async (request) => {
    try {
      assert(request.batch.startsWith('projects/'), '须指定完整项目本地批次');
      const dir = readBatch(request.batch);
      const plan = readSeal(dir, 'registration');
      const state = await acquire(dir, plan, request);
      if (process.connected) {
        process.send({ phase: state.phase, owner: state.owner }, (error) => {
          if (error) console.error('启动回执未送达', error.message);
        });
        process.disconnect();
      }
      await supervise(dir, plan, state, request.batch);
    } catch (error) {
      if (process.connected) {
        process.send({ error: error.message });
        process.disconnect();
      } else console.error(error);
      process.exitCode = 2;
    }
  });
}
