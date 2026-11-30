import assert from 'node:assert/strict';
import test from 'node:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { actionDispatch, fixture, present } from './events-fixture.js';

test('修正只写成 A，B 工具失败、处置回调丢失时按实际净变化复查一次', async (t) => {
  const { workspace, start, send } = await fixture(t);
  for (const path of ['a.js', 'b.js']) await writeFile(join(workspace, path), 'old\n');
  await start();
  const change = async (
    name: string,
    before: string,
    after: string,
    actionId?: string,
    success = true,
  ) => {
    const callId = (actionId ?? 'first') + name,
      path = name + '.js';
    const input = {
      callId,
      actionId,
      edits: [{ path, before, after }],
      targets: [{ path, module: '.' }],
    };
    let pre = await send('pre-edit', input);
    if (pre.remind) pre = await send('pre-edit', input);
    assert.equal(pre.status, 'registered');
    if (success) await writeFile(join(workspace, path), after);
    assert.equal((await send('post-edit', { callId, success })).status, 'registered');
  };
  await change('a', 'old\n', 'bad\n');
  await change('b', 'old\n', 'bad\n');
  const review = actionDispatch((await send('claim', { phase: 'review' })).dispatch);
  assert.equal(review.fragments.length, 2);
  const findings = review.fragments.map((f) => ({
    id: f.path,
    fragmentId: f.id,
    message: '契约不符',
  }));
  await send('report', {
    actionId: review.actionId,
    coverage: review.fragments.map((f) => ({ ...f, read: true })),
    findings,
    conclusion: '两处需修正',
  });
  const fix = actionDispatch((await send('stop', { eventId: 'fix' })).dispatch);
  assert.equal(fix.phase, 'fix');
  await change('a', 'bad\n', 'fixed\n', fix.actionId);
  await change('b', 'bad\n', 'fixed\n', fix.actionId, false);
  const recheck = actionDispatch((await send('stop', { eventId: 'recheck' })).dispatch);
  assert.equal(recheck?.phase, 'recheck');
  assert.deepEqual(
    recheck.fragments.map((f) => f.path),
    ['a.js'],
  );
  await send('report', {
    actionId: recheck.actionId,
    coverage: recheck.fragments.map((f) => ({ ...f, read: true })),
    findings: [{ id: 'new', fragmentId: recheck.fragments[0].id, message: '仍有问题' }],
  });
  const end = await send('stop', { eventId: 'end' });
  assert.equal(end.done, true);
  assert.equal(end.dispatch, undefined);
  assert.ok(present(end.summary).unresolved.some((f) => f.id === 'b.js'));
  assert.ok(present(end.summary).unresolved.some((f) => f.id === 'new'));
});

test('成功回调丢失时，已确认执行的调用能与交付对账，仅写前意图保留未知', async (t) => {
  const { workspace, start, send } = await fixture(t);
  await start();
  for (const path of ['actual.js', 'intent.js']) {
    const pre = {
      targets: [{ path, module: '.' }],
      callId: path,
      edits: [{ path, before: '', after: 'new\n' }],
    };
    if ((await send('pre-edit', pre)).remind) await send('pre-edit', pre);
    if (path === 'actual.js')
      assert.equal((await send('tool-started', { callId: path })).status, 'registered');
    await writeFile(join(workspace, path), 'new\n');
  }
  const result = await send('stop', { eventId: 'go' });
  assert.deepEqual(
    actionDispatch(result.dispatch).fragments.map((f) => f.path),
    ['actual.js'],
  );
  const summary = present((await send('summary')).summary);
  assert.ok(summary.unknownDelivery.some((f) => f.path === 'intent.js'));
});

test('已审片段被他人改写且归属未知时保留发现，不能报告为撤销', async (t) => {
  const { workspace, start, send } = await fixture(t);
  await start();
  const path = 'a.js';
  const edit = {
    callId: 'A',
    targets: [{ path, module: '.' }],
    edits: [{ path, before: '', after: 'mine\n' }],
  };
  await send('pre-edit', edit);
  await send('pre-edit', edit);
  await writeFile(join(workspace, path), 'mine\n');
  await send('post-edit', { callId: 'A', success: true });
  const claimed = actionDispatch((await send('claim', { phase: 'review' })).dispatch);
  const f = claimed.fragments[0];
  await send('report', {
    actionId: claimed.actionId,
    coverage: [{ ...f, read: true }],
    findings: [{ id: 'F', fragmentId: f.id, message: '缺少契约' }],
  });
  await writeFile(join(workspace, path), 'unrelated new contents\n');
  const summary = present((await send('stop', { eventId: 'finish' })).summary);
  assert.equal(summary.withdrawn.includes(f.id), false);
  assert.ok(summary.unknown.includes(f.id));
  assert.ok(summary.unresolved.some((f) => f.id === 'F'));
});

test('子工作树合入主工作树后经共享入口确认交付版本', async (t) => {
  const { workspace, start, send } = await fixture(t);
  const { execFileSync } = await import('node:child_process');
  const git = (dir: string, ...args: string[]) =>
    execFileSync(
      'git',
      ['-C', dir, '-c', 'user.name=Praxis', '-c', 'user.email=test@example.invalid', ...args],
      { stdio: 'pipe' },
    );
  git(workspace, 'init', '-q');
  const path = 'item.js';
  await writeFile(join(workspace, path), 'old\n');
  git(workspace, 'add', '.');
  git(workspace, 'commit', '-qm', 'base');
  const child = workspace + '-child';
  git(workspace, 'worktree', 'add', '-qb', 'child', child);
  await start();
  assert.equal(
    (await send('delegate', { worker: 'child', delegationId: 'job', worktree: child })).status,
    'registered',
  );
  const event = {
    actor: 'child',
    callId: 'write',
    edits: [{ path, before: 'old\n', after: 'mine\n' }],
    targets: [{ path, module: '.' }],
  };
  await send('pre-edit', event);
  await send('pre-edit', event);
  await writeFile(join(child, path), 'mine\n');
  await send('post-edit', { actor: 'child', callId: 'write', success: true });
  assert.equal(present((await send('summary')).summary).fragments.length, 0);
  git(child, 'add', '.');
  git(child, 'commit', '-qm', 'work');
  git(workspace, 'merge', '--ff-only', 'child');
  const review = actionDispatch((await send('stop', { eventId: 'stop' })).dispatch);
  assert.equal(review.fragments[0].actor, 'child');
  assert.equal(review.fragments[0].after, 'mine\n');
});

test('相同调用标识被用于互相冲突的编辑时不认领其差异', async (t) => {
  const { workspace, start, send } = await fixture(t);
  await start();
  const path = 'a.js',
    common = { callId: 'same', targets: [{ path, module: '.' }] };
  const first = { ...common, edits: [{ path, before: '', after: 'first' }] };
  await send('pre-edit', first);
  await send('pre-edit', first);
  const conflict = await send('pre-edit', {
    ...common,
    edits: [{ path, before: '', after: 'second' }],
  });
  assert.equal(conflict.status, 'conflict');
  await writeFile(join(workspace, path), 'first');
  await send('post-edit', { callId: 'same', success: true });
  const end = await send('stop', { eventId: 'end' });
  assert.equal(end.dispatch, undefined);
  assert.ok(present(end.summary).unknownDelivery.some((f) => f.path === path));
});
