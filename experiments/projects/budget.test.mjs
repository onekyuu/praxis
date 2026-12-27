import assert from 'node:assert/strict';
import test from 'node:test';
import { fingerprint } from '../evaluators/source/snapshot.mjs';
import { schedule } from './schedule.mjs';
import { nextPosition } from './budget.mjs';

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
