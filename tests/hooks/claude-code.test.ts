import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { processEvent } from '../../src/hooks/events.js';
import { fixture } from './claude-code-fixture.js';

test('Claude Edit 从仓库外执行：首次阻止指导、重试交回原权限、成功编辑后主 Stop 派审一次', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Edit src/main.ts to return 2.' });
  const first = await f.hook('PreToolUse', f.edit);
  assert.equal(first.hookSpecificOutput?.permissionDecision, 'deny');
  assert.match(first.hookSpecificOutput?.permissionDecisionReason ?? '', /praxis:source-guidance/);
  assert.match(first.hookSpecificOutput?.permissionDecisionReason ?? '', /PRAXIS_HOOK_CONTEXT/);
  assert.equal(
    (await f.hook('PreToolUse', f.edit)).hookSpecificOutput?.permissionDecision,
    undefined,
  );
  await writeFile(join(f.workspace, 'src/main.ts'), 'export const answer = 2;\n');
  await f.hook('PostToolUse', {
    ...f.edit,
    tool_response: { filePath: join(f.workspace, 'src/main.ts'), success: true },
  });
  assert.equal((await f.active()).writes[0].actor, 'main');
  const stop = { stop_hook_active: false, last_assistant_message: 'Changed answer to 2.' };
  const output = await f.hook('Stop', stop);
  assert.equal(output.decision, 'block');
  assert.match(output.reason ?? '', /praxis:source-review/);
  assert.equal((await f.active()).actions?.length, 1);
  assert.equal((await f.hook('Stop', stop)).decision, undefined);
  assert.equal((await f.active()).actions?.length, 1);
});

test('Claude Write 与 Edit 按实际写入者隔离，SubagentStop 只回传且不能派审', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Implement the feature in src.' });
  await f.hook('SubagentStart', { agent_id: 'worker', agent_type: 'general-purpose' });
  await f.hook('PreToolUse', f.edit);
  const child = {
    agent_id: 'worker',
    tool_name: 'Write',
    tool_use_id: 'call-1',
    tool_input: {
      file_path: join(f.workspace, 'src/child.ts'),
      content: 'export const child = true;\n',
    },
  };
  assert.equal((await f.hook('PreToolUse', child)).hookSpecificOutput?.permissionDecision, 'deny');
  assert.equal(
    (await f.hook('PreToolUse', child)).hookSpecificOutput?.permissionDecision,
    undefined,
  );
  await writeFile(join(f.workspace, 'src/child.ts'), 'export const child = true;\n');
  await f.hook('PostToolUse', {
    ...child,
    tool_response: { filePath: join(f.workspace, 'src/child.ts'), type: 'create' },
  });
  assert.equal((await f.active()).writes[0].actor, 'worker');
  const stop = await f.hook('SubagentStop', {
    agent_id: 'worker',
    agent_type: 'general-purpose',
    agent_transcript_path: '/tmp/agent-worker.jsonl',
    last_assistant_message: 'Child complete.',
    stop_hook_active: false,
  });
  assert.equal(stop.decision, undefined);
  assert.match(stop.systemMessage ?? '', /src\/child\.ts/);
  assert.equal((await f.active()).actions?.length ?? 0, 0);
  assert.equal(
    (await f.hook('Stop', { stop_hook_active: false, last_assistant_message: 'Done.' })).decision,
    'block',
  );
  assert.equal((await f.active()).actions?.[0].fragments[0].actor, 'worker');
});

test('失败的 Edit 不记成功；宿主确认中断时旧任务立即关闭', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Edit src/main.ts.' });
  await f.hook('PreToolUse', f.edit);
  await f.hook('PreToolUse', f.edit);
  await f.hook('PostToolUseFailure', { ...f.edit, error: 'Edit failed', is_interrupt: false });
  assert.equal((await f.active()).writes[0].success, false);
  await f.hook('PostToolUseFailure', { ...f.edit, error: 'Interrupted', is_interrupt: true });
  assert.equal((await f.task())?.closed, true);
  assert.equal(
    (await f.hook('Stop', { last_assistant_message: 'Late.', stop_hook_active: false })).decision,
    undefined,
  );
});

test('已领取自动修正的交付版本过期时拒绝工具执行', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Edit src/main.ts.' });
  await f.hook('PreToolUse', f.edit);
  await f.hook('PreToolUse', f.edit);
  await writeFile(join(f.workspace, 'src/main.ts'), 'export const answer = 2;\n');
  await f.hook('PostToolUse', f.edit);
  await f.hook('Stop', { stop_hook_active: false, last_assistant_message: 'Edited.' });
  const review = (await f.active()).actions?.[0];
  assert.ok(review);
  assert.equal(
    (
      await processEvent(
        {
          ...f.host,
          type: 'report',
          actionId: review.id,
          coverage: review.fragments.map((v) => ({ ...v, read: true })),
          findings: [{ id: 'F1', fragmentId: review.fragments[0].id, message: 'Wrong answer.' }],
          conclusion: 'Fix needed.',
        },
        { stateDir: f.stateDir },
      )
    ).status,
    'registered',
  );
  const dispatched = await f.hook('Stop', {
    stop_hook_active: true,
    last_assistant_message: 'Review found F1.',
  });
  assert.equal(dispatched.decision, 'block');
  assert.equal((await f.active()).actions?.at(-1)?.phase, 'fix');
  await writeFile(join(f.workspace, 'src/main.ts'), 'export const replacement = 99;\n');
  const output = await f.hook('PreToolUse', {
    ...f.edit,
    tool_use_id: 'fix-call',
    tool_input: {
      file_path: join(f.workspace, 'src/main.ts'),
      old_string: 'answer = 2',
      new_string: 'answer = 3',
    },
  });
  assert.equal(output.hookSpecificOutput?.permissionDecision, 'deny');
  assert.match(output.hookSpecificOutput?.permissionDecisionReason ?? '', /自动修正/);
  assert.equal((await f.active()).pendingWrites.length, 0);
});

test('Write 新建尚不存在的模块目录仍取得首次指导并记录创建', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Implement a new source module.' });
  const write = {
    tool_name: 'Write',
    tool_use_id: 'new-module',
    tool_input: {
      file_path: join(f.workspace, 'src/new/module.ts'),
      content: 'export const value = 1;\n',
    },
  };
  assert.equal((await f.hook('PreToolUse', write)).hookSpecificOutput?.permissionDecision, 'deny');
  assert.equal(
    (await f.hook('PreToolUse', write)).hookSpecificOutput?.permissionDecision,
    undefined,
  );
  await mkdir(join(f.workspace, 'src/new'));
  await writeFile(join(f.workspace, 'src/new/module.ts'), 'export const value = 1;\n');
  await f.hook('PostToolUse', write);
  assert.equal((await f.active()).writes[0].success, true);
  assert.equal((await f.active()).writes[0].edits?.[0].change, 'added');
});
