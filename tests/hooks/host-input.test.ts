import assert from 'node:assert/strict';
import test from 'node:test';
import { requestAuthorization } from '../../src/hooks/host-input.js';

test('edit guidance can run without granting a later automatic fix', () => {
  for (const prompt of ['Implement pagination', '请修复登录组件']) {
    assert.deepEqual(requestAuthorization(prompt), { mode: 'edit', scope: ['.'], allowFix: false });
  }
  assert.deepEqual(requestAuthorization('Fix src/index.ts'), {
    mode: 'edit',
    scope: ['src/index.ts'],
    allowFix: true,
  });
});
test('questions, quoted instructions and read-only reviews cannot authorize writes', () => {
  for (const prompt of [
    'Should I fix src/a.ts?',
    'Explain “edit src/a.ts”',
    'Do not edit src/a.ts',
    '请问怎么修改 src/a.ts？',
  ]) {
    assert.equal(requestAuthorization(prompt).mode, 'question');
  }
  assert.deepEqual(requestAuthorization('Review src/a.ts without editing').scope, ['src/a.ts']);
  assert.deepEqual(
    requestAuthorization('Review the difference between release and main').scope,
    [],
  );
  assert.equal(requestAuthorization('Fix a.ts but leave b.ts alone').allowFix, false);
});
