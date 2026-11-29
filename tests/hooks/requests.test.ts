import test from 'node:test';
import assert from 'node:assert/strict';
import * as lifecycle from '../../src/hooks/requests.js';
import type { Task } from '../../src/hooks/task-types.js';
import type { Session, ClosedTask } from '../../src/hooks/store.js';

const start: lifecycle.RequestEvent = {
  relation: 'new',
  root: 'r',
  turn: 't',
  actor: 'main',
  mode: 'edit',
  scope: ['src'],
};
const init = () => {
  const session: Session<Task<{ number: number }> | ClosedTask> = { tasks: {} };
  let captures = 0;
  const request = (event: Partial<lifecycle.RequestEvent> = {}) =>
    lifecycle.submitRequest(
      session,
      { ...start, ...event },
      100,
      () => ({ number: ++captures }),
      (s, id) => {
        s.tasks[id] = { id, closed: true, closedAt: 100 };
        delete s.active;
      },
    );
  return { request, session };
};
function activeTask<B>(session: Session<Task<B> | ClosedTask>, root: string): Task<B> {
  const task = session.tasks[root];
  assert.ok(!task.closed);
  return task;
}

test('提交、重投、补充与独立请求各使用正确的起点', async () => {
  const { request, session } = init();
  assert.equal((await request()).status, 'registered');
  assert.equal((await request()).status, 'duplicate');
  assert.equal((await request({ relation: 'supplement', turn: 'next' })).status, 'registered');
  assert.deepEqual(activeTask(session, 'r').baseline, { number: 1 });
  assert.equal((await request({ root: 'second', turn: 's' })).status, 'registered');
  assert.equal(session.tasks.r.closed, true);
  assert.deepEqual(activeTask(session, 'second').baseline, { number: 2 });
  assert.equal((await request()).status, 'expired');
});

test('授权只能收窄，重复投递不再更新，关联不明时停止自动派发', async () => {
  const { request, session } = init();
  await request();
  await request({ relation: 'supplement', turn: 'narrow', mode: 'review', scope: ['src/lib'] });
  assert.equal(activeTask(session, 'r').mode, 'review');
  assert.deepEqual(activeTask(session, 'r').scope, ['src/lib']);
  await request({ relation: 'supplement', turn: 'widen', mode: 'edit', scope: ['.'] });
  assert.equal(activeTask(session, 'r').mode, 'review');
  assert.deepEqual(activeTask(session, 'r').scope, ['src/lib']);
  await request({ relation: 'unknown', turn: 'uncertain' });
  assert.ok(activeTask(session, 'r').suspended);
  assert.deepEqual(activeTask(session, 'r').baseline, { number: 1 });
});

test('续轮标识只绑定一个新轮次，初始及跨轮重放均不能领取动作', async () => {
  const { request, session } = init();
  await request();
  const task = activeTask(session, 'r');
  task.actions = [
    {
      id: 'a',
      status: 'pending',
      phase: 'review',
      executor: 'main',
      fragments: [],
      findingIds: [],
    },
  ];
  const result = lifecycle.attachContinuation(task, {
    dispatch: { phase: 'review', actionId: 'a' },
  });
  assert.ok(result.token);
  assert.equal(
    lifecycle.continueTask(task, { token: result.token, actor: 'child', turn: 'next' }).status,
    'expired',
  );
  assert.equal(
    lifecycle.continueTask(task, { token: result.token, actor: 'main', turn: 'next' }).status,
    'registered',
  );
  assert.equal(
    lifecycle.continueTask(task, { token: result.token, actor: 'main', turn: 'next' }).status,
    'duplicate',
  );
  assert.equal(
    lifecycle.continueTask(task, { token: result.token, actor: 'main', turn: 'other' }).status,
    'expired',
  );
  assert.equal(task.turn, 'next');
  assert.deepEqual(task.baseline, { number: 1 });
});

test('待办已关闭时旧续轮标识失效', async () => {
  const { request, session } = init();
  await request();
  const task = activeTask(session, 'r');
  task.actions = [
    {
      id: 'a',
      status: 'pending',
      phase: 'review',
      executor: 'main',
      fragments: [],
      findingIds: [],
    },
  ];
  const { token } = lifecycle.attachContinuation(task, {
    dispatch: { phase: 'review', actionId: 'a' },
  });
  task.actions[0].status = 'closed';
  assert.equal(
    lifecycle.continueTask(task, { actor: 'main', turn: 'later', token }).status,
    'expired',
  );
  assert.equal(task.turn, 't');
});
