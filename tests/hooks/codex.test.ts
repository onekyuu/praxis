import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transact } from '../../src/hooks/store.js';
import type { Task } from '../../src/hooks/task-types.js';
import type { ClosedTask } from '../../src/hooks/store.js';

async function fixture(t: test.TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'praxis-codex-hook-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const workspace = join(dir, 'workspace'),
    stateDir = join(dir, 'state');
  await mkdir(join(workspace, 'src'), { recursive: true });
  await mkdir(join(workspace, 'tests'));
  await writeFile(join(workspace, 'src/a.ts'), 'export const value = 1;\n');
  const plugin = join(dir, 'installed plugin');
  await cp(fileURLToPath(new URL('../../src/hooks/', import.meta.url)), join(plugin, 'hooks'), {
    recursive: true,
  });
  const native = {
    cwd: workspace,
    session_id: 'codex-session',
    turn_id: 'turn-1',
    permission_mode: 'default',
  };
  async function hook(hook_event_name: string, fields: Record<string, unknown> = {}) {
    const child = spawn(process.execPath, [join(plugin, 'hooks/codex.mjs')], {
      cwd: dir,
      env: { ...process.env, PRAXIS_STATE_DIR: stateDir },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '',
      stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.stdin.end(JSON.stringify({ ...native, hook_event_name, ...fields }));
    const code = await new Promise<number | null>((resolve, reject) => {
      child.on('error', reject);
      child.on('close', resolve);
    });
    assert.equal(code, 0, stderr);
    return JSON.parse(stdout) as {
      decision?: string;
      reason?: string;
      systemMessage?: string;
      hookSpecificOutput?: {
        permissionDecision?: string;
        permissionDecisionReason?: string;
        additionalContext?: string;
      };
    };
  }
  async function task(root = 'turn-1') {
    const result = await transact<Task | ClosedTask, Task | ClosedTask | undefined>(
      { workspace, session: 'codex:codex-session' },
      { stateDir },
      (session) => session.tasks[root],
    );
    assert.ok(result && !('status' in result) && !result.closed);
    return result;
  }
  return { dir, workspace, stateDir, hook, task };
}
const patch =
  '*** Begin Patch\n*** Update File: src/a.ts\n@@\n-export const value = 1;\n+export const value = 2;\n*** Add File: tests/b.test.ts\n+export const test = true;\n*** End Patch';
const tool = { tool_name: 'apply_patch', tool_use_id: 'call-1', tool_input: { command: patch } };

test('Codex installed hook outside repository binds native request and reminds both modules once', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Implement the feature in this project.' });
  const first = await f.hook('PreToolUse', tool);
  assert.equal(first.hookSpecificOutput?.permissionDecision, 'deny');
  assert.match(first.hookSpecificOutput?.permissionDecisionReason ?? '', /praxis:source-guidance/);
  assert.match(first.hookSpecificOutput?.permissionDecisionReason ?? '', /src/);
  assert.match(first.hookSpecificOutput?.permissionDecisionReason ?? '', /tests/);
  assert.match(first.hookSpecificOutput?.permissionDecisionReason ?? '', /PRAXIS_HOOK_CONTEXT/);
  const retry = await f.hook('PreToolUse', tool);
  assert.equal(retry.hookSpecificOutput?.permissionDecision, undefined);
  const state = await f.task();
  assert.deepEqual(state.guidance?.map((g) => g.module).sort(), ['src', 'tests']);
  assert.equal(state.pendingWrites.length, 1);
  assert.equal(state.pendingWrites[0].executionObserved, undefined);
});

test('Codex native post-edit produces one review continuation and rejects another turn replay', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Implement the feature in this project.' });
  await f.hook('PreToolUse', tool);
  await f.hook('PreToolUse', tool);
  await writeFile(join(f.workspace, 'src/a.ts'), 'export const value = 2;\n');
  await writeFile(join(f.workspace, 'tests/b.test.ts'), 'export const test = true;\n');
  await f.hook('PostToolUse', {
    ...tool,
    tool_response: 'Success. Updated the following files:\nM src/a.ts\nA tests/b.test.ts',
  });
  const stop = await f.hook('Stop', { stop_hook_active: false });
  assert.equal(stop.decision, 'block');
  assert.match(stop.reason ?? '', /praxis:source-review/);
  assert.equal((await f.task()).actions?.length, 1);
  assert.equal((await f.hook('Stop', { stop_hook_active: false })).decision, undefined);
  await f.hook('UserPromptSubmit', { turn_id: 'turn-2', prompt: stop.reason });
  assert.equal((await f.task()).turn, 'turn-2');
  await f.hook('UserPromptSubmit', { turn_id: 'turn-2', prompt: stop.reason });
  assert.equal((await f.task()).turn, 'turn-2');
  await f.hook('UserPromptSubmit', { turn_id: 'turn-3', prompt: stop.reason });
  assert.equal((await f.task()).turn, 'turn-2');
  await f.hook('Interrupt', { turn_id: 'turn-2' });
  assert.equal((await f.hook('Stop', { turn_id: 'turn-2' })).decision, undefined);
  assert.equal(
    (await f.hook('UserPromptSubmit', { turn_id: 'turn-4', prompt: stop.reason })).decision,
    undefined,
  );
  assert.equal(await readFile(join(f.workspace, 'src/a.ts'), 'utf8'), 'export const value = 2;\n');
});

test('Codex unsafe and unrecognized writes retain native permissions and cannot claim execution', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Implement the feature in this project.' });
  await symlink(f.dir, join(f.workspace, 'escape'));
  for (const path of ['../outside.ts', join(f.dir, 'outside.ts'), 'escape/outside.ts']) {
    const output = await f.hook('PreToolUse', {
      ...tool,
      tool_input: { command: `*** Begin Patch\n*** Add File: ${path}\n+bad\n*** End Patch` },
    });
    assert.equal(output.hookSpecificOutput?.permissionDecision, undefined);
    assert.match(output.systemMessage ?? '', /路径/);
  }
  assert.equal(
    (await f.hook('PreToolUse', { ...tool, tool_name: 'Bash' })).hookSpecificOutput
      ?.permissionDecision,
    undefined,
  );
  assert.equal(
    (await f.hook('PreToolUse', { ...tool, tool_use_id: undefined })).hookSpecificOutput
      ?.permissionDecision,
    undefined,
  );
  assert.equal((await f.task()).pendingWrites.length, 0);
});

test('Codex question, missing identity, stale turn and ambiguous next prompt never dispatch edits', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Explain how this module works.' });
  assert.equal(
    (await f.hook('PreToolUse', tool)).hookSpecificOutput?.permissionDecision,
    undefined,
  );
  assert.equal((await f.hook('Stop')).decision, undefined);
  await f.hook('UserPromptSubmit', {
    turn_id: 'turn-2',
    prompt: 'Implement the feature in this project.',
  });
  assert.equal(
    (await f.hook('PreToolUse', tool)).hookSpecificOutput?.permissionDecision,
    undefined,
  );
  assert.equal(
    (await f.hook('PreToolUse', { ...tool, turn_id: undefined })).hookSpecificOutput
      ?.permissionDecision,
    undefined,
  );
  await f.hook('UserPromptSubmit', { turn_id: 'turn-3', prompt: 'Also change the other module.' });
  assert.equal(
    (await f.hook('PreToolUse', { ...tool, turn_id: 'turn-3' })).hookSpecificOutput
      ?.permissionDecision,
    undefined,
  );
  assert.equal((await f.task('turn-2')).suspended, true);
});

test('Codex follows registered correction action on continuation writes and ignores failed output', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Fix src/a.ts' });
  const single = {
    ...tool,
    tool_input: {
      command:
        '*** Begin Patch\n*** Update File: src/a.ts\n@@\n-export const value = 1;\n+export const value = 2;\n*** End Patch',
    },
  };
  await f.hook('PreToolUse', single);
  await f.hook('PreToolUse', single);
  await writeFile(join(f.workspace, 'src/a.ts'), 'export const value = 2;\n');
  await f.hook('PostToolUse', {
    ...single,
    tool_response: 'Success. Updated the following files:\nM src/a.ts',
  });
  const review = await f.hook('Stop');
  await f.hook('UserPromptSubmit', { turn_id: 'turn-2', prompt: review.reason });
  const state = await f.task(),
    action = state.actions?.[0];
  assert.ok(action);
  const { processEvent } = await import('../../src/hooks/events.js');
  const result = await processEvent(
    {
      workspace: f.workspace,
      session: 'codex:codex-session',
      root: 'turn-1',
      turn: 'turn-2',
      actor: 'codex:codex-session',
      type: 'report',
      actionId: action.id,
      coverage: action.fragments.map((fragment) => ({ ...fragment, read: true })),
      findings: [{ id: 'finding', fragmentId: action.fragments[0].id, message: 'Use value 3' }],
      conclusion: 'one correction',
    },
    { stateDir: f.stateDir },
  );
  assert.equal(result.status, 'registered');
  const fix = await f.hook('Stop', { turn_id: 'turn-2' });
  assert.equal(fix.decision, 'block');
  await f.hook('UserPromptSubmit', { turn_id: 'turn-3', prompt: fix.reason });
  const correction = {
    ...single,
    turn_id: 'turn-3',
    tool_use_id: 'correct',
    tool_input: {
      command:
        '*** Begin Patch\n*** Update File: src/a.ts\n@@\n-export const value = 2;\n+export const value = 3;\n*** End Patch',
    },
  };
  await f.hook('PreToolUse', correction);
  const pending = (await f.task()).pendingWrites[0];
  assert.equal(
    pending.actionId,
    (await f.task()).actions?.find((item) => item.phase === 'fix')?.id,
  );
  await f.hook('PostToolUse', { ...correction, tool_response: 'Failed to find expected lines' });
  assert.equal((await f.task()).writes.at(-1)?.success, false);
  await writeFile(join(f.workspace, 'src/a.ts'), 'export const value = 99;\n');
  const stale = await f.hook('PreToolUse', { ...correction, tool_use_id: 'stale-fix' });
  assert.equal(stale.hookSpecificOutput?.permissionDecision, 'deny');
  assert.match(stale.hookSpecificOutput?.permissionDecisionReason ?? '', /失效|不可用/);
  const again = await f.hook('PreToolUse', { ...correction, tool_use_id: 'stale-fix-again' });
  assert.equal(again.hookSpecificOutput?.permissionDecision, 'deny');
});

test('Codex extracts delete and move targets and only newly encountered modules on retry', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Implement the feature in this project.' });
  const move = {
    ...tool,
    tool_input: {
      command:
        '*** Begin Patch\n*** Delete File: src/a.ts\n*** Update File: tests/old.test.ts\n*** Move to: lib/new.ts\n@@\n-old\n+new\n*** End Patch',
    },
  };
  const first = await f.hook('PreToolUse', move);
  assert.equal(first.hookSpecificOutput?.permissionDecision, 'deny');
  assert.deepEqual((await f.task()).guidance?.map((g) => g.module).sort(), ['lib', 'src', 'tests']);
  const next = await f.hook('PreToolUse', {
    ...tool,
    tool_input: {
      command:
        '*** Begin Patch\n*** Add File: src/new.ts\n+ok\n*** Add File: another/new.ts\n+ok\n*** End Patch',
    },
  });
  assert.match(next.hookSpecificOutput?.permissionDecisionReason ?? '', /首次编辑模块 another：/);
});

test('Codex explicit supplement narrows scope and old closed prompt cannot suspend a new task', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Implement the feature in this project.' });
  await f.hook('UserPromptSubmit', { turn_id: 'turn-2', prompt: '补充：Fix src/a.ts' });
  assert.deepEqual((await f.task()).scope, ['src/a.ts']);
  assert.equal((await f.task()).turn, 'turn-2');
  await f.hook('UserPromptSubmit', {
    turn_id: 'turn-3',
    prompt: 'New task: Implement the feature in this project.',
  });
  assert.equal((await f.task('turn-3')).mode, 'edit');
  await f.hook('UserPromptSubmit', { prompt: 'Implement the feature in this project.' });
  assert.equal((await f.task('turn-3')).suspended, undefined);
  assert.equal(
    (await f.hook('PreToolUse', { ...tool, turn_id: 'turn-3' })).hookSpecificOutput
      ?.permissionDecision,
    'deny',
  );
});
