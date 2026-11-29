import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import * as hooks from '../../src/hooks/events.js';

import type { HookEvent, HookOptions, HookResult } from '../../src/hooks/task-types.js';

function present<T>(value: T | null | undefined): T {
  assert.ok(value !== undefined && value !== null);
  return value;
}

function actionDispatch(dispatch: HookResult['dispatch']) {
  assert.ok(dispatch && 'actionId' in dispatch);
  return dispatch;
}

async function fixture(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'praxis-events-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const workspace = join(dir, 'repo'),
    stateDir = join(dir, 'state');
  await mkdir(workspace);
  const context = { workspace, session: 's', root: 'r', actor: 'main', turn: 't' };
  const send = (
    type: string,
    fields: Partial<HookEvent> = {},
    options: HookOptions = {},
  ): Promise<HookResult> =>
    hooks.processEvent({ ...context, type, ...fields }, { stateDir, ...options });
  const start = (fields: Partial<HookEvent> = {}) =>
    send('request', { relation: 'new', mode: 'edit', ...fields });
  return { workspace, stateDir, context, send, start };
}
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

test('只读入口冻结暂存版并保留部分报告，当前交付发生漂移时列出失效及新增项', async (t) => {
  const { workspace, start, send } = await fixture(t);
  const { execFileSync } = await import('node:child_process');
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', workspace, ...args], { stdio: 'pipe' });
  git('init', '--quiet');
  await writeFile(join(workspace, 'a.js'), 'index A\n');
  await writeFile(join(workspace, 'b.js'), 'index B\n');
  git('add', 'a.js', 'b.js');
  await start({
    mode: 'review',
    comparison: { base: 'empty', target: 'index', currentDelivery: true },
  });
  await writeFile(join(workspace, 'a.js'), 'different worktree\n');
  const action = actionDispatch((await send('claim', { phase: 'review' })).dispatch);
  assert.ok(action);
  const a = present(action.fragments.find((f) => f.path === 'a.js'));
  assert.equal(a.after, 'index A\n');
  assert.match(present(a.comparison), /empty.*index/);
  assert.equal((await send('pre-edit', { actionId: action.actionId })).status, 'expired');
  const report = {
    actor: 'main',
    actionId: action.actionId,
    coverage: [{ ...a, read: true }],
    findings: [],
    conclusion: '已读 A',
  };
  assert.equal((await send('report', report, { taskBytes: 1 })).status, 'unavailable');
  git('add', 'a.js');
  const final = await send('stop', { eventId: 'end', visibleReports: [report] });
  assert.equal(final.done, true);
  assert.ok(present(final.summary).reviewed.includes(a.id));
  assert.ok(
    present(final.summary).unreviewed.includes(
      present(action.fragments.find((f) => f.path === 'b.js')).id,
    ),
  );
  assert.ok(present(present(final.summary).drift).invalidated.includes(a.id));
  assert.ok(present(present(final.summary).drift).added.some((f) => f.path === 'a.js'));
});

test('只读审查可登记补选条款，暂存版不能用工作树诊断抵扣', async (t) => {
  const { workspace, send, start } = await fixture(t);
  await writeFile(join(workspace, 'a.ts'), 'a\n');
  await start({ mode: 'review', comparison: { base: 'empty', target: 'worktree' } });
  await send('guidance', {
    stage: 'review',
    module: '.',
    rules: [{ section: 'W03', kind: 'diagnostic', project: 'formatter', version: 'v' }],
  });
  const claim = actionDispatch((await send('claim', { phase: 'review' })).dispatch);
  const f = claim.fragments[0];
  assert.deepEqual(f.diagnosticClauses, ['W03']);
  const checked = {
    ...f,
    read: true,
    clauses: [{ id: 'W03', status: 'verified', evidence: 'check', version: 'other' }],
  };
  await send('report', {
    actionId: claim.actionId,
    coverage: [checked],
    findings: [],
    conclusion: 'checked',
  });
  const final = await send('stop', { eventId: 'end' });
  assert.deepEqual(present(final.summary).passed, []);
  assert.deepEqual(present(final.summary).fragments[0].missingClauses, ['W03']);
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

test('新规则版本与直接调用契约均使旧报告失效', async (t) => {
  const { workspace, start, send } = await fixture(t);
  await writeFile(join(workspace, 'caller.js'), 'expects errors\n');
  await start({ scope: ['api.js'], dependencies: { 'api.js': ['caller.js'] } });
  const pre = {
    targets: [{ module: '.', path: 'api.js' }],
    callId: 'call',
    edits: [{ path: 'api.js', before: '', after: 'save()\n' }],
  };
  const select = (version: string) =>
    send('guidance', {
      module: '.',
      rules: [{ section: 'F08', version, project: 'caller.js', digest: 'selection-' + version }],
    });
  await select('v1');
  if ((await send('pre-edit', pre)).remind) await send('pre-edit', pre);
  await writeFile(join(workspace, 'api.js'), 'save()\n');
  await send('post-edit', { callId: 'call', success: true });
  const first = actionDispatch((await send('claim', { phase: 'review' })).dispatch);
  await select('v2');
  const second = actionDispatch((await send('claim', { phase: 'review' })).dispatch);
  assert.ok(second, '条款变更需要重新核对');
  await writeFile(join(workspace, 'caller.js'), 'expects rejection\n');
  const third = actionDispatch((await send('claim', { phase: 'review' })).dispatch);
  assert.ok(third, '调用契约变更需要重新核对');
  await send('report', {
    actionId: first.actionId,
    coverage: first.fragments.map((f) => ({ ...f, read: true })),
    conclusion: '最早的版本',
  });
  const summary = present((await send('summary')).summary);
  assert.equal(summary.reviewed.length, 0);
  assert.equal(summary.unreviewed.length, 1);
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

test('收窄到仍在范围内的只读动作可以交付结果，超出范围的待办立即失效', async (t) => {
  const { workspace, start, send } = await fixture(t);
  await start();
  for (const path of ['a.js', 'b.js']) {
    const pre = {
      callId: path,
      targets: [{ path, module: '.' }],
      edits: [{ path, before: '', after: path }],
    };
    if ((await send('pre-edit', pre)).remind) await send('pre-edit', pre);
    await writeFile(join(workspace, path), path);
    await send('post-edit', { callId: path, success: true });
  }
  const fragments = present((await send('summary')).summary).fragments;
  const actions = [];
  for (const f of fragments)
    actions.push(
      actionDispatch((await send('claim', { phase: 'review', fragmentIds: [f.id] })).dispatch),
    );
  await send('request', { relation: 'supplement', turn: 't2', mode: 'review', scope: ['a.js'] });
  for (const a of actions) {
    const retained = a.fragments[0].path === 'a.js';
    const check = await send('check-action', { actionId: a.actionId, turn: 't2' });
    assert.equal(check.status, retained ? 'registered' : 'expired');
  }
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

test('只读审查在已领取的动作内补选条款，实际覆盖可随原动作结算', async (t) => {
  const { workspace, start, send } = await fixture(t);
  await writeFile(join(workspace, 'a.ts'), 'save()\n');
  await start({ mode: 'review', comparison: { base: 'empty', target: 'worktree' } });
  const action = actionDispatch((await send('claim', { phase: 'review' })).dispatch);
  const selected = await send('guidance', {
    actionId: action.actionId,
    stage: 'review',
    module: '.',
    rules: [{ section: 'F08', version: '1', project: 'caller.ts' }],
  });
  assert.equal(selected.status, 'registered');
  const f = selected.fragments?.[0];
  assert.ok(f);
  await send('report', {
    actionId: action.actionId,
    coverage: [
      { ...f, read: true, clauses: [{ id: 'F08', status: 'verified', evidence: 'caller.ts:3' }] },
    ],
    findings: [],
    conclusion: '无发现',
  });
  const end = await send('stop', { eventId: 'end' });
  assert.equal(end.done, true);
  assert.deepEqual(present(end.summary).passed, [f.id]);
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
