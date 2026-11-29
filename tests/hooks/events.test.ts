import assert from 'node:assert/strict';
import test from 'node:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { HookResult } from '../../src/hooks/task-types.js';
import { fixture, present } from './events-fixture.js';

test('普通问答通过同一入口结束，既无提醒也无自动派发', async (t) => {
  const { start, send } = await fixture(t);
  assert.equal((await start({ mode: 'question' })).status, 'registered');
  assert.equal(
    (await send('pre-edit', { targets: [{ path: 'a.ts', module: '.' }] })).remind,
    undefined,
  );
  const result = await send('stop', { eventId: 'stop1' });
  assert.equal(result.done, true);
  assert.equal(result.dispatch, undefined);
  assert.equal((await send('stop', { eventId: 'stop2' })).status, 'expired');
});

test('跨进程共享的写前提醒只拦截首次登记，路径和配额失败交回宿主', async (t) => {
  const { start, send } = await fixture(t);
  await start();
  const target = (path: string) => ({ path: path + '/one.ts', module: path });
  assert.deepEqual(
    (await send('pre-edit', { targets: [target('src'), target('tests'), null] })).remind,
    ['src', 'tests'],
  );
  const retry = await send('pre-edit', { targets: [target('src'), target('tests'), target('ui')] });
  assert.deepEqual(retry.remind, ['ui']);
  const denied = await send('pre-edit', { targets: [target('large')] }, { taskBytes: 8 });
  assert.equal(denied.status, 'unavailable');
  assert.equal(denied.remind, undefined);
  assert.ok(present(denied.gaps).length);
  assert.equal((await send('pre-edit', { targets: [target('src')] })).remind, undefined);
  assert.equal(
    (await send('pre-edit', { actor: 'unrelated', targets: [target('other')] })).status,
    'expired',
  );
});

test('委派的写入者独立登记；中断及替换任务后子回调均不能复活旧请求', async (t) => {
  const { start, send } = await fixture(t);
  await start();
  assert.equal(
    (await send('delegate', { worker: 'child', delegationId: 'job' })).status,
    'registered',
  );
  assert.deepEqual(
    (await send('pre-edit', { actor: 'child', targets: [{ path: 'a.js', module: '.' }] })).remind,
    ['.'],
  );
  assert.equal((await send('stop', { actor: 'child', eventId: 'stop' })).status, 'expired');
  assert.equal((await send('interrupt')).done, true);
  assert.equal((await send('report', { actor: 'child' })).status, 'expired');
  await start({ root: 'r2', turn: 't2' });
  assert.equal((await send('report', { actor: 'child' })).status, 'expired');
  assert.equal((await start()).status, 'expired');
});

test('同一次交付经写前、写后和停止事件进入审查，重投停止不会重复派发', async (t) => {
  const { workspace, start, send } = await fixture(t);
  await writeFile(join(workspace, 'a.js'), 'old\n');
  await start();
  const change = {
    callId: 'edit-1',
    targets: [{ path: 'a.js', module: '.' }],
    edits: [{ path: 'a.js', before: 'old\n', after: 'new\n' }],
  };
  await send('pre-edit', change);
  assert.equal((await send('pre-edit', change)).remind, undefined);
  await writeFile(join(workspace, 'a.js'), 'new\n');
  assert.equal((await send('post-edit', { callId: 'edit-1', success: true })).status, 'registered');
  const first = await send('stop', { eventId: 'stop' });
  assert.equal(first.dispatch?.phase, 'review');
  assert.ok(first.dispatch && 'actionId' in first.dispatch);
  assert.equal(first.dispatch.fragments[0].path, 'a.js');
  assert.ok(first.token);
  assert.equal((await send('stop', { eventId: 'stop' })).dispatch, undefined);
  assert.equal(
    (await send('continue', { turn: 'next', token: first.token })).actionId,
    first.dispatch.actionId,
  );
  assert.equal((await send('continue', { turn: 'replay', token: first.token })).status, 'expired');
});

test('登记脚本跨进程从宿主绑定读取身份，只开放 Skill 操作', async (t) => {
  const { stateDir, context, send, start } = await fixture(t);
  await start();
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const script = fileURLToPath(new URL('../../src/hooks/record.mjs', import.meta.url));
  const record = (payload: unknown, identity = context) => {
    const child = spawnSync(process.execPath, [script], {
      cwd: context.workspace,
      input: JSON.stringify(payload),
      encoding: 'utf8',
      env: {
        ...process.env,
        PRAXIS_HOOK_CONTEXT: JSON.stringify(identity),
        PRAXIS_STATE_DIR: stateDir,
      },
    });
    assert.equal(child.status, 0, child.stderr);
    return JSON.parse(child.stdout) as HookResult;
  };
  const input = {
    type: 'guidance',
    module: '.',
    rules: [{ section: 'writing.md#w03', version: '1', project: 'config' }],
  };
  assert.equal(record(input).status, 'registered');
  assert.equal(record(input).status, 'duplicate');
  assert.equal(record({ ...input, actor: 'intruder' }).status, 'conflict');
  assert.equal(record({ type: 'request', relation: 'new', mode: 'edit' }).status, 'unavailable');
  assert.equal(record(input, { ...context, root: 'other' }).status, 'expired');
  assert.deepEqual(present((await send('summary')).summary).guidanceGaps, [
    { actor: 'main', module: '.' },
  ]);
});

test('关联不明时停止自动动作，主会话仍可交付已有范围和缺口', async (t) => {
  const { start, send } = await fixture(t);
  await start();
  await send('pre-edit', { targets: [{ module: 'src', path: 'src/one.js' }] });
  await send('request', { relation: 'unknown', turn: 'unknown' });
  const end = await send('stop', { eventId: 'end' });
  assert.equal(end.done, true);
  assert.equal(end.dispatch, undefined);
  assert.ok(present(end.summary).gaps.length);
  assert.deepEqual(present(end.summary).guidanceGaps, [{ actor: 'main', module: 'src' }]);
});

test('状态不可写时交回可见报告，标出覆盖未知且不重复派发', async (t) => {
  const { workspace, start, send } = await fixture(t);
  await start();
  const report = { actor: 'main', actionId: 'from-host', conclusion: '只能交回可见结果' };
  const result = await send(
    'stop',
    { eventId: 's', visibleReports: [report] },
    { stateDir: workspace },
  );
  assert.equal(result.status, 'unavailable');
  assert.equal(result.dispatch, undefined);
  assert.equal(result.done, true);
  assert.deepEqual(result.visibleReports, [report]);
  assert.ok(present(result.gaps).length);
});
