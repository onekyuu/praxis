import assert from 'node:assert/strict';
import test from 'node:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ActionDispatch } from '../../src/hooks/actions.js';
import { actionDispatch, fixture, present } from './events-fixture.js';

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
  const actions: ActionDispatch[] = [];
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
