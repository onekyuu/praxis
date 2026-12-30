import assert from 'node:assert/strict';
import test from 'node:test';
import { fingerprint } from '../evaluators/source/snapshot.mjs';
import { schedule } from './schedule.mjs';
import { balances, batchBudget, nextPosition, prepareBudget, recordCharge } from './budget.mjs';

function fixture() {
  const slots = schedule({ purpose: 'baseline', seed: '1a'.repeat(32) });
  const execution = { tokens: 100, uncachedInput: 60, seconds: 10, toolEvents: 4 };
  const verification = { tokens: 40, uncachedInput: 20, seconds: 5, toolEvents: 2 };
  const plan = {
    purpose: 'baseline',
    slots,
    settings: { timeout: 30 },
    budget: {
      limits: {
        sessions: 96,
        tokens: 6720,
        uncachedInput: 3840,
        seconds: 720,
        toolEvents: 288,
        humanSeconds: 600,
      },
      forecast: { generation: execution, review: execution, verification },
      verification: 1,
      setup: 0,
      calibration: 0,
    },
  };
  const approval = { registration: fingerprint(plan), approved: true, evidence: '仅合成对照' };
  const entries = slots.slice(0, 2).map((slot, position) => ({
    ...execution,
    position,
    role: slot.direction,
    session: 'mock-' + position,
    status: 'complete',
    reused: false,
  }));
  const ledger = {
    entries,
    registration: approval.registration,
    humanSeconds: 12,
    firstPairChecked: true,
  };
  return { plan, ledger, approval, entries, check: () => nextPosition(plan, approval, ledger) };
}

test('首对属于既定位置，未结复核仍占用整轮额度', () => {
  const { entries, check, ledger, plan } = fixture();
  assert.equal(check(), 2);
  entries.push({
    ...plan.budget.forecast.verification,
    role: 'verification',
    position: 0,
    ordinal: 0,
    status: 'complete',
    session: 'check',
    reused: false,
  });
  assert.equal(check(), 2);
  ledger.firstPairChecked = false;
  assert.throws(check, /首对/);
  entries.length = 0;
  assert.equal(check(), 0);
});
test('缺授权、重复费用、缺测、超时、超支和剩余容量不足均停止', () => {
  for (const [modify, reason] of [
    [
      ({ approval }) => {
        approval.approved = false;
      },
      /整轮授权/,
    ],
    [
      ({ plan }) => {
        plan.budget.limits.tokens++;
      },
      /整轮授权/,
    ],
    [
      ({ entries }) => {
        entries[1].session = entries[0].session;
      },
      /重复费用/,
    ],
    [
      ({ entries }) => {
        entries[1].position = 0;
      },
      /位置重复/,
    ],
    [
      ({ entries }) => {
        entries[1].tokens = null;
      },
      /缺测/,
    ],
    [
      ({ entries }) => {
        entries[0].status = 'timeout';
      },
      /超时/,
    ],
    [
      ({ entries }) => {
        entries[0].seconds = 31;
      },
      /受测超时/,
    ],
    [
      ({ entries }) => {
        entries[1].tokens = 6721;
      },
      /已超支/,
    ],
    [
      ({ entries }) => {
        entries[1].tokens = 101;
      },
      /待结复核/,
    ],
    [
      ({ entries }) => {
        entries[0].toolEvents++;
      },
      /工具|toolEvents/,
    ],
    [
      ({ ledger }) => {
        ledger.humanSeconds = null;
      },
      /抽查/,
    ],
    [
      ({ entries }) => {
        for (const session of ['a', 'b'])
          entries.push({ ...entries[0], role: 'verification', session, ordinal: 0 });
      },
      /复核重复/,
    ],
  ]) {
    const input = fixture();
    modify(input);
    assert.throws(input.check, reason);
  }
});

test('新批次允许跨项目乱序结算，未结的每场受测和复核只预留一次', () => {
  const { plan, approval, ledger, entries, check } = fixture();
  const { reserved } = prepareBudget(plan);
  const { humanSeconds, ...limits } = plan.budget.limits;
  assert.deepEqual(reserved, limits);
  assert.throws(() => batchBudget(plan, null, ledger), /授权/);
  entries.push(
    { ...entries[0], position: 6, role: plan.slots[6].direction, session: 'mock-6' },
    { ...entries[0], position: 2, role: plan.slots[2].direction, session: 'mock-2' },
    {
      ...entries[0],
      ...plan.budget.forecast.verification,
      position: 6,
      role: 'verification',
      ordinal: 0,
      session: 'check-6',
    },
  );
  assert.throws(check, /位置重复、缺失/);
  const result = batchBudget(plan, approval, ledger);
  assert.deepEqual(result.spent, {
    sessions: 5,
    tokens: 440,
    uncachedInput: 260,
    toolEvents: 18,
    seconds: 45,
    humanSeconds: 12,
  });
  assert.deepEqual(result.reserved, {
    sessions: 91,
    tokens: 6280,
    uncachedInput: 3580,
    seconds: 675,
    toolEvents: 270,
  });
  entries.at(-1).position = 5;
  assert.throws(() => batchBudget(plan, approval, ledger), /未绑定/);
  entries.at(-1).position = 6;
  entries.at(-1).tokens += 2;
  assert.throws(() => batchBudget(plan, approval, ledger), /待结复核/);
  assert.equal(balances(plan, ledger).spent.tokens, 442);
});

test('重复通知不增加费用，冲突凭据不覆盖原件', () => {
  const { ledger, entries } = fixture();
  const original = structuredClone(ledger);
  assert.equal(recordCharge(ledger, { ...entries[0] }), false);
  assert.throws(() => recordCharge(ledger, { ...entries[0], tokens: 99 }), /冲突/);
  assert.throws(() => recordCharge(ledger, { ...entries[0], session: 'another' }), /冲突/);
  assert.throws(() => recordCharge(ledger, { ...entries[0], position: 8 }), /会话重复/);
  assert.deepEqual(ledger, original);
});

test('部分费用仅抵扣同一任务预留，完整凭据补齐后替换下界', () => {
  const { plan, approval, ledger, entries } = fixture();
  const complete = entries.pop();
  const partial = {
    position: 1,
    role: complete.role,
    session: complete.session,
    status: 'interrupted',
    tokens: 45,
  };
  assert.equal(recordCharge(ledger, partial), true);
  assert.throws(() => batchBudget(plan, approval, ledger), /中断/);
  const { spent, reserved, incomplete } = balances(plan, ledger);
  assert.equal(spent.sessions, 2);
  assert.equal(spent.tokens, 145);
  assert.equal(reserved.tokens, 6575);
  assert.equal(reserved.sessions, 94);
  assert.equal(reserved.toolEvents, 284);
  assert.deepEqual(incomplete, ['status', 'uncachedInput', 'toolEvents', 'seconds']);
  assert.throws(() => recordCharge(ledger, { ...complete, tokens: 40, uncachedInput: 10 }), /冲突/);
  assert.equal(recordCharge(ledger, complete), true);
  assert.equal(entries.length, 2);
  assert.equal(batchBudget(plan, approval, ledger).spent.tokens, 200);
});

test('无会话号的缺测记录保留未决预留，已知超支不能挤占其他位置', () => {
  const { plan, ledger, entries } = fixture();
  entries.length = 0;
  recordCharge(ledger, {
    role: plan.slots[0].direction,
    position: 0,
    status: 'interrupted',
    tokens: 122,
  });
  const { spent, reserved, incomplete } = balances(plan, ledger);
  assert.equal(spent.sessions, null);
  assert.equal(spent.seconds, null);
  assert.equal(spent.tokens, 122);
  assert.equal(reserved.tokens, 6620);
  assert.equal(reserved.sessions, 96);
  assert(incomplete.includes('sessions'));
});

test('在途实耗抵扣自身预留，超过预估一单位时不挤用待复核额度', () => {
  const { plan, ledger, approval } = fixture();
  const task = {
    position: 2,
    ordinal: 0,
    role: plan.slots[2].direction,
    session: 'active',
    status: 'running',
    tokens: 100,
  };
  const { spent, reserved } = batchBudget(plan, approval, ledger, [task]);
  assert.equal(spent.tokens, 300);
  assert.equal(reserved.tokens, 6420);
  assert.equal(spent.sessions + reserved.sessions, 96);
  assert.throws(() => batchBudget(plan, approval, ledger, [{ ...task, tokens: 101 }]), /待结复核/);
  assert.throws(
    () => batchBudget(plan, approval, ledger, [task, { ...task, session: 'other' }]),
    /重复预留/,
  );
  assert.throws(() => batchBudget(plan, approval, ledger, [{ ...task, usageGap: '冲突' }]), /在途/);
  assert.equal(ledger.entries.length, 2);
});

test('累计秒在毫秒边界允许相等，预算少一毫秒即停', () => {
  const { plan, ledger } = fixture();
  ledger.entries[0].seconds = 0.1;
  ledger.entries[1].seconds = 0.2;
  const run = (seconds) => {
    plan.budget.limits.seconds = seconds;
    const registration = fingerprint(plan);
    return batchBudget(
      plan,
      { registration, approved: true, evidence: '仅合成' },
      { ...ledger, registration },
    );
  };
  assert.equal(run(700.3).spent.seconds, 0.3);
  assert.throws(() => run(700.299), /seconds 不足/);
});
