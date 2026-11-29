import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { processEvent } from '../../src/hooks/events.js';

import type { HookEvent, HookResult } from '../../src/hooks/task-types.js';

function present<T>(value: T | null | undefined): T {
  assert.ok(value !== undefined && value !== null);
  return value;
}

function actionDispatch(dispatch: HookResult['dispatch']) {
  assert.ok(dispatch && 'actionId' in dispatch);
  return dispatch;
}

test('两个登记进程同时领取，随后经同一入口返回审查与处置', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'praxis-record-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const workspace = join(dir, 'workspace'),
    stateDir = join(dir, 'state');
  await mkdir(workspace);
  const host = { workspace, session: 's', root: 'r', turn: 't', actor: 'main' };
  const send = (type: string, event: Partial<HookEvent> = {}): Promise<HookResult> =>
    processEvent({ ...host, type, ...event }, { stateDir });
  function record(actor: string, input: unknown) {
    const script = fileURLToPath(new URL('../../src/hooks/record.mjs', import.meta.url));
    return new Promise<HookResult>((resolve, reject) => {
      const child = spawn(process.execPath, [script], {
        cwd: workspace,
        env: {
          ...process.env,
          PRAXIS_HOOK_CONTEXT: JSON.stringify({ ...host, actor }),
          PRAXIS_STATE_DIR: stateDir,
        },
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let out = '',
        err = '';
      child.stdout.on('data', (s) => (out += s));
      child.stderr.on('data', (s) => (err += s));
      child.on('error', reject);
      child.on('close', (code) => {
        if (code !== 0) return reject(new Error(err));
        try {
          resolve(JSON.parse(out) as HookResult);
        } catch (e) {
          reject(e);
        }
      });
      child.stdin.end(JSON.stringify(input));
    });
  }
  await send('request', { relation: 'new', mode: 'edit' });
  await send('delegate', { worker: 'child', delegationId: 'job' });
  const body = '采用接口约定';
  const rule = {
    section: 'F08',
    version: '1',
    digest: createHash('sha256').update(body).digest('hex'),
    project: 'one.ts',
  };
  const received = await Promise.all([
    record('main', { type: 'guidance', module: '.', rules: [{ ...rule, body }] }),
    record('child', { type: 'guidance', module: '.', rules: [rule] }),
  ]);
  assert.deepEqual(
    received.map((item) => item.delivered),
    [true, false],
  );
  assert.deepEqual(present((await send('summary')).summary).guidanceGaps, [
    { actor: 'child', module: '.' },
  ]);
  const path = 'one.ts';
  const pre = {
    callId: 'edit',
    edits: [{ path, before: '', after: 'bad\n' }],
    targets: [{ path, module: '.' }],
  };
  await send('pre-edit', pre);
  await send('pre-edit', pre);
  await writeFile(join(workspace, path), 'bad\n');
  await send('post-edit', { callId: 'edit', success: true });
  const claims = await Promise.all(
    ['main', 'child'].map((actor) => record(actor, { type: 'claim', phase: 'review' })),
  );
  assert.deepEqual(claims.map((r) => r.status).sort(), ['duplicate', 'registered']);
  const review = actionDispatch(present(claims.find((r) => r.dispatch)).dispatch),
    actor = review.executor;
  const other = actor === 'main' ? 'child' : 'main';
  const report = {
    type: 'report',
    actionId: review.actionId,
    coverage: review.fragments.map((f) => ({ ...f, read: true })),
    findings: [{ id: 'F1', fragmentId: review.fragments[0].id, message: '非法返回类型' }],
    conclusion: '一项发现',
  };
  assert.equal((await record(other, report)).status, 'conflict');
  assert.equal((await record(actor, report)).status, 'registered');
  assert.equal((await record(actor, report)).status, 'duplicate');
  const fix = actionDispatch(
    (await record('main', { type: 'claim', phase: 'fix', findingIds: ['F1'] })).dispatch,
  );
  assert.ok(fix);
  const result = {
    type: 'disposition',
    actionId: fix.actionId,
    results: [{ findingId: 'F1', status: 'exception', reason: '接口明确允许返回空值' }],
  };
  assert.equal((await record('main', result)).status, 'registered');
  assert.equal((await record('main', result)).status, 'duplicate');
  const final = await send('stop', { eventId: 'end' });
  assert.equal(final.done, true);
  assert.equal(present(final.summary).unresolved.length, 0);
});
