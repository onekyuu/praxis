import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { join } from 'node:path';
import { batchJSON, readSeal } from '../evaluators/source/batch.mjs';
import { fingerprint, inside, sha256 } from '../evaluators/source/snapshot.mjs';
import { balances, batchBudget } from './budget.mjs';
import { missingEvidence } from './decision.mjs';
import { partialUsage } from './session.mjs';

export function taskDirectory(dir, { position, role, ordinal = 0 }) {
  assert(Number.isSafeInteger(position) && position >= 0, '位置无效');
  assert(Number.isSafeInteger(ordinal) && ordinal >= 0, '复核序号无效');
  return join(
    dir,
    role === 'verification' ? 'verification-' + position + '-' + ordinal : 'slot-' + position,
  );
}

export function seal(dir, name, value) {
  const bytes = batchJSON(value);
  const exclusive = { flag: 'wx', mode: 0o600, flush: true };
  fs.writeFileSync(join(dir, name + '.json'), bytes, exclusive);
  fs.writeFileSync(join(dir, name + '.sha256'), sha256(bytes) + '\n', exclusive);
}

export function checkpoint(dir, plan) {
  const last = fs
    .readdirSync(dir)
    .filter((name) => /^checkpoint-\d{8}$/.test(name))
    .sort()
    .at(-1);
  if (!last) return null;
  const root = inside(dir, last);
  const state = readSeal(root, 'state');
  const ledger = readSeal(root, 'ledger');
  assert.equal(state.revision, Number(last.slice(11)), '快照版本不符');
  assert.equal(state.ledgerDigest, fingerprint(ledger), '快照与账本不符');
  assert.equal(ledger.registration, fingerprint(plan), '快照与登记不符');
  return { ...state, ledger };
}

// 只发布非空目录。同一旧版上的两个写入者只有一个能原子改名成功，不抢删旧锁。
export function publish(dir, state) {
  const { ledger, ...data } = state;
  const revision = state.revision + 1;
  const updatedAt = new Date().toISOString();
  const pending = fs.mkdtempSync(join(dir, '.pending-'));
  seal(pending, 'ledger', ledger);
  seal(pending, 'state', { ...data, revision, updatedAt, ledgerDigest: fingerprint(ledger) });
  const target = join(dir, 'checkpoint-' + String(revision).padStart(8, '0'));
  fs.renameSync(pending, target);
  Object.assign(state, { revision, updatedAt });
}

// PID 被复用或无权检查时不能以静默时间判断原调用已经结束。
export function processState(owner) {
  if (!owner) return 'absent';
  assert(
    Number.isSafeInteger(owner.pid) && owner.pid > 0 && /^[a-f0-9-]{36}$/.test(owner.id),
    '缺少进程身份',
  );
  try {
    process.kill(owner.pid, 0);
  } catch (error) {
    if (error.code === 'ESRCH') return 'exited';
    return 'unknown';
  }
  const result = spawnSync('/bin/ps', ['-ww', '-p', String(owner.pid), '-o', 'command='], {
    encoding: 'utf8',
    timeout: 2000,
  });
  if (result.status !== 0) return 'unknown';
  return result.stdout.trim().split(/\s+/).includes(owner.id) ? 'running' : 'mismatch';
}

export function inFlight(dir, state) {
  const charges = [];
  for (const { position, role, ordinal } of state.active) {
    const out = taskDirectory(dir, { position, role, ordinal });
    if (!fs.existsSync(join(out, 'events.jsonl'))) continue;
    const row = partialUsage(out);
    charges.push({ position, role, ordinal, status: 'running', reused: false, ...row });
  }
  return charges;
}

export function closed(dir) {
  return (
    fs.existsSync(join(dir, 'stop.json')) ||
    fs.existsSync(join(dir, 'closed', 'authorization.json'))
  );
}

export function checkDispatch(dir, plan, state) {
  assert(!closed(dir) && !state.stop && !missingEvidence(state.scores), '已有停止决定或必测缺证');
  const authorization = readSeal(dir, 'authorization');
  const digest = fingerprint(authorization);
  assert(!state.authorization || state.authorization === digest, '授权凭据已变化');
  batchBudget(plan, authorization, state.ledger, inFlight(dir, state));
  return digest;
}

export function status(dir, plan, state) {
  const entries = state.ledger.entries.filter((row) => row.status === 'complete');
  const subjects = entries.filter((row) => row.role !== 'verification').length;
  const positions = Map.groupBy(plan.slots.keys(), (i) => {
    const slot = plan.slots[i];
    return [slot.project, slot.direction, slot.repeat].join('/');
  });
  const finished = [...positions.values()].filter((group) =>
    group.every((i) => Object.hasOwn(state.scores, i)),
  ).length;
  const active = state.active.map((task) => {
    const out = taskDirectory(dir, task);
    const times = ['events.jsonl', 'stderr', 'exit.json'].map(
      (name) => fs.statSync(join(out, name), { throwIfNoEntry: false })?.mtimeMs ?? 0,
    );
    const lastActivity = new Date(Math.max(Date.parse(task.startedAt), ...times)).toISOString();
    return { ...task, process: processState(task.worker), lastActivity };
  });
  const controller = processState(state.owner);
  const interrupted = controller === 'exited';
  return {
    phase: interrupted ? 'interrupted' : state.phase,
    implementation: state.implementation,
    stop: state.stop,
    closed: closed(dir) || Boolean(state.stop),
    reason: state.reason ?? (interrupted ? '调度进程已退出，请核对现场后显式恢复' : undefined),
    controller,
    owner: state.owner,
    startedAt: state.startedAt,
    updatedAt: state.updatedAt,
    endedAt: state.endedAt,
    active,
    firstGroup: state.firstGroup,
    subjects: { completed: subjects, planned: plan.slots.length },
    verification: {
      completed: entries.length - subjects,
      planned: plan.slots.length * plan.budget.verification,
    },
    groups: { completed: finished, planned: positions.size },
    ...balances(plan, state.ledger, inFlight(dir, state)),
  };
}
