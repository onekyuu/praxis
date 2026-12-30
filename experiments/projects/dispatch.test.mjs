import assert from 'node:assert/strict';
import test from 'node:test';
import { nextTask, firstGroupSize } from './dispatch.mjs';
import { schedule } from './schedule.mjs';
import { scoreDecision } from './decision.mjs';

test('必要工作未证会阻止扩大发题，不影响原有源码判定', () => {
  const { state, next } = fixture('baseline', 1);
  const result = {
    direction: 'generation',
    expected: [],
    rules: {},
    rows: [],
    process: { work: [{ status: 'UNKNOWN', reason: '写后未复查' }] },
  };
  state.scores[0] = scoreDecision(result, 'a');
  assert.equal(next(), null);
  assert.equal(state.scores[0].missing[0].reason, '写后未复查');
  result.process.work[0].status = 'PASS';
  assert.deepEqual(scoreDecision(result, 'b').missing, []);
});

test('按登记区分观察与必测，缺行也不能派发另一侧', () => {
  const { plan, state, next } = fixture('baseline', 2);
  const item = { rule: 'MOD-20', responsibility: '共享政策' };
  const result = {
    direction: 'generation',
    rules: { 'MOD-20': '模块' },
    expected: [item],
    rows: [{ ...item, status: 'UNKNOWN' }],
  };
  state.ledger.entries = [
    { position: 0, status: 'complete', role: plan.slots[0].direction },
    { position: 0, status: 'complete', role: 'verification', ordinal: 0 },
  ];
  state.scores[0] = scoreDecision(result, 'a');
  assert.equal(next(), null);
  state.scores[0] = scoreDecision({ ...result, rows: [] }, 'b');
  assert.equal(next(), null);
  state.scores[0] = scoreDecision({ ...result, expected: [{ ...item, required: false }] }, 'c');
  assert.equal(next().position, 1);
  state.stop = { reason: '已终止' };
  assert.equal(next(), null);
});

function fixture(purpose, concurrency, verification = 1) {
  const slots = schedule({ purpose, seed: '1a'.repeat(32), concurrency });
  const plan = { slots, purpose, concurrency, budget: { verification } };
  const state = { scores: {}, active: [], ledger: { entries: [], firstPairChecked: false } };
  return { plan, state, next: () => nextTask(plan, state) };
}

test('未登记并发时只运行一场，盲核的每个序号和评分都完成后才能切换版本', () => {
  const { plan, state, next } = fixture('baseline', undefined, 2);
  for (const task of [
    { position: 0, role: plan.slots[0].direction, ordinal: 0 },
    { position: 0, role: 'verification', ordinal: 0 },
    { position: 0, role: 'verification', ordinal: 1 },
  ]) {
    assert.deepEqual(next(), task);
    state.active.push(task);
    assert.equal(next(), null);
    state.ledger.entries.push({ ...state.active.pop(), status: 'complete' });
  }
  assert.equal(next(), null);
  state.scores[0] = {};
  assert.equal(next().position, 1);
  state.ledger.entries[0].status = 'interrupted';
  assert.equal(next(), null);
  state.ledger.entries.shift();
  assert.throws(next, /缺少已结会话/);
});

for (const [purpose, versions, count] of [
  ['baseline', 2, 48],
  ['release', 3, 72],
]) {
  test(purpose + ' 首组独占，交错结算仍保持项目顺序和轮次边界', () => {
    const { plan, state, next } = fixture(purpose, 2);
    const { slots } = plan;
    const { active, ledger, scores } = state;
    assert.equal(firstGroupSize(plan), versions);
    while (Object.keys(scores).length < count) {
      for (let task = next(); task; task = next()) {
        const slot = slots[task.position];
        assert(active.length < 2);
        if (!ledger.firstPairChecked) assert(task.position < versions);
        for (const other of active) {
          assert.notEqual(slot.project, slots[other.position].project);
          assert.equal(slot.repeat, slots[other.position].repeat);
        }
        for (let i = 0; i < task.position; i++) {
          if (slots[i].project === slot.project || slots[i].repeat < slot.repeat)
            assert(Object.hasOwn(scores, i));
        }
        active.push(task);
      }
      if (Object.keys(scores).length === versions && !ledger.firstPairChecked) {
        assert.equal(active.length, 0);
        ledger.firstPairChecked = true;
        continue;
      }
      const task = active.pop();
      assert(task, '未完成时不应停派');
      assert(
        !ledger.entries.some((row) => row.position === task.position && row.role === task.role),
      );
      if (task.role === 'verification') {
        assert(ledger.entries.some((row) => row.position === task.position));
        scores[task.position] = {};
      }
      ledger.entries.push({ ...task, status: 'complete' });
    }
    assert.equal(next(), null);
    assert.deepEqual(active, []);
    assert.equal(ledger.entries.length, count * 2);
    assert.equal(ledger.entries.filter((row) => row.role === 'verification').length, count);
    assert(ledger.entries[versions * 2].position > versions, '先结算后启动的独立项目');
  });
}
