import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { processEvent } from '../../src/hooks/events.js';

import type { HookEvent, HookOptions, HookResult } from '../../src/hooks/task-types.js';

export function present<T>(value: T | null | undefined): T {
  assert.ok(value !== undefined && value !== null);
  return value;
}

export function actionDispatch(dispatch: HookResult['dispatch']) {
  assert.ok(dispatch && 'actionId' in dispatch);
  return dispatch;
}

export async function fixture(t: TestContext) {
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
  ): Promise<HookResult> => processEvent({ ...context, type, ...fields }, { stateDir, ...options });
  const start = (fields: Partial<HookEvent> = {}) =>
    send('request', { relation: 'new', mode: 'edit', ...fields });
  return { workspace, stateDir, context, send, start };
}
