import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import * as guidance from '../../src/hooks/guidance.js';

const task = (): guidance.GuidanceTask => ({ mode: 'edit' });
const actor = 'writer';
const edit = (...modules: string[]) => ({
  actor,
  targets: modules.map((module) => ({ path: module + '/a.ts', module })),
});

test('首次写入同时提示源码和测试模块，重试只提示新模块', () => {
  const state = task();
  assert.deepEqual(guidance.beforeEdit(state, edit('src', 'tests')).remind, ['src', 'tests']);
  assert.deepEqual(guidance.beforeEdit(state, edit('src', 'tests', 'ui')).remind, ['ui']);
  assert.equal(guidance.beforeEdit(state, edit('src')).remind, undefined);
});

test('未解析的路径、部分解析与模块约定变化分别结算', () => {
  const state = task();
  assert.ok(guidance.beforeEdit(state, { actor, targets: [] }).gaps.length);
  const request = { actor, targets: [null, { path: 'src/a.ts', module: 'src', policy: 'v1' }] };
  const reply = guidance.beforeEdit(state, request);
  assert.deepEqual(reply.remind, ['src']);
  assert.ok(reply.gaps.length);
  assert.deepEqual(
    guidance.beforeEdit(state, {
      actor,
      targets: [{ path: 'src/a.ts', module: 'src', policy: 'v2' }],
    }).remind,
    ['src'],
  );
  assert.equal(guidance.guidanceGaps(state).filter((g) => g.module === 'src').length, 1);
});

test('仅链接、截断正文和他人登记不能证明交付给实际写入者', () => {
  const state = task();
  const body = '读取权威来源。';
  const digest = createHash('sha256').update(body).digest('hex');
  const base = {
    actor,
    module: 'src',
    policy: '',
    rules: [{ section: 'modules.md#m05', version: '1', digest, project: 'src/store.ts' }],
  };
  guidance.beforeEdit(state, edit('src'));
  assert.equal(guidance.registerGuidance(state, base, 1).delivered, false);
  assert.equal(
    guidance.registerGuidance(state, { ...base, rules: [{ ...base.rules[0], body: '读取' }] }, 2)
      .delivered,
    false,
  );
  const full = { ...base, rules: [{ ...base.rules[0], body }] };
  assert.equal(guidance.registerGuidance(state, { ...full, actor: 'other' }, 3).delivered, true);
  assert.deepEqual(guidance.guidanceGaps(state), [{ actor, module: 'src' }]);
  assert.equal(guidance.registerGuidance(state, full, 4).deliveredAt, 4);
  assert.equal(guidance.registerGuidance(state, full, 5).status, 'duplicate');
  assert.deepEqual(guidance.guidanceGaps(state), []);
});

test('已放行的写入即使稍后收到正文也保留写前缺口', () => {
  const state = task(),
    target = edit('src');
  guidance.beforeEdit(state, target);
  guidance.beforeEdit(state, { ...target, now: 40 });
  const body = '正文';
  const digest = createHash('sha256').update(body).digest('hex');
  guidance.registerGuidance(
    state,
    {
      actor,
      module: 'src',
      rules: [{ section: 'test', version: '1', digest, body, project: 'a.ts' }],
    },
    45,
  );
  assert.deepEqual(guidance.guidanceGaps(state), [{ actor, module: 'src', firstUnguidedAt: 40 }]);
});
