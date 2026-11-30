import assert from 'node:assert/strict';
import test from 'node:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { processEvent } from '../../src/hooks/events.js';
import { fixture } from './claude-code-fixture.js';

test('缺请求标识、未知子执行者及未解析路径不抢占宿主权限', async (t) => {
  const f = await fixture(t);
  const absent = await f.hook('UserPromptSubmit', {
    prompt_id: undefined,
    prompt: 'Edit src/main.ts.',
  });
  assert.match(absent.systemMessage ?? '', /请求/);
  assert.equal(await f.task(), undefined);
  assert.equal(
    (await f.hook('PreToolUse', { ...f.edit, prompt_id: undefined })).hookSpecificOutput
      ?.permissionDecision,
    undefined,
  );
  await f.hook('UserPromptSubmit', { prompt: 'Edit src/main.ts.' });
  assert.equal(
    (await f.hook('PreToolUse', { ...f.edit, agent_id: 'unknown-worker' })).hookSpecificOutput
      ?.permissionDecision,
    undefined,
  );
  assert.equal(
    (await f.hook('PreToolUse', { ...f.edit, tool_input: { file_path: '/outside/file.ts' } }))
      .hookSpecificOutput?.permissionDecision,
    undefined,
  );
  assert.equal((await f.active()).guidance?.length ?? 0, 0);
});

test('中断没有 Stop：子返回不续轮，同会话明确新请求隔离旧结果', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Edit src/main.ts.' });
  await f.hook('SubagentStart', { agent_id: 'worker', agent_type: 'general-purpose' });
  await f.hook('PreToolUse', { ...f.edit, agent_id: 'worker' });
  await f.hook('PreToolUse', { ...f.edit, agent_id: 'worker' });
  const substop = {
    agent_id: 'worker',
    agent_type: 'general-purpose',
    stop_hook_active: false,
    last_assistant_message: 'Late result.',
  };
  assert.equal((await f.hook('SubagentStop', substop)).decision, undefined);
  assert.equal((await f.active()).actions?.length ?? 0, 0);
  await f.hook('UserPromptSubmit', {
    prompt_id: 'prompt-2',
    prompt: 'New task: implement a new feature in src.',
  });
  assert.equal((await f.task())?.closed, true);
  assert.equal((await f.active('prompt-2')).writes.length, 0);
  assert.equal((await f.active('prompt-2')).mode, 'edit');
  await f.hook('PostToolUse', { ...f.edit, agent_id: 'worker', tool_response: {} });
  assert.equal((await f.hook('SubagentStop', substop)).decision, undefined);
  assert.equal((await f.active('prompt-2')).writes.length, 0);
  assert.equal((await f.active('prompt-2')).actions?.length ?? 0, 0);
});

test('含糊下一请求暂停旧基线，普通问答不提醒、不派发', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Edit src/main.ts.' });
  const start = (await f.active()).createdAt;
  await f.hook('UserPromptSubmit', { prompt_id: 'prompt-2', prompt: 'And what about that?' });
  assert.equal((await f.active()).suspended, true);
  assert.equal((await f.active()).createdAt, start);
  assert.equal(
    (await f.hook('PreToolUse', { ...f.edit, prompt_id: 'prompt-2' })).hookSpecificOutput
      ?.permissionDecision,
    undefined,
  );
  const g = await fixture(t);
  await g.hook('UserPromptSubmit', { prompt: 'What is a closure?' });
  assert.equal(
    (await g.hook('PreToolUse', g.edit)).hookSpecificOutput?.permissionDecision,
    undefined,
  );
  assert.equal(
    (await g.hook('Stop', { last_assistant_message: 'An explanation.', stop_hook_active: false }))
      .decision,
    undefined,
  );
});

test('主请求 Stop 续轮使用当前待办，报告完成后同请求可结束且新请求重建基线', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Edit src/main.ts.' });
  await f.hook('PreToolUse', f.edit);
  await f.hook('PreToolUse', f.edit);
  await writeFile(join(f.workspace, 'src/main.ts'), 'export const answer = 2;\n');
  await f.hook('PostToolUse', f.edit);
  await f.hook('Stop', { stop_hook_active: false, last_assistant_message: 'Edited.' });
  const action = (await f.active()).actions?.[0];
  assert.ok(action);
  assert.equal(
    (
      await processEvent(
        {
          ...f.host,
          type: 'report',
          actionId: action.id,
          coverage: action.fragments.map((v) => ({ ...v, read: true })),
          findings: [],
          conclusion: 'No findings.',
        },
        { stateDir: f.stateDir },
      )
    ).status,
    'registered',
  );
  assert.equal(
    (await f.hook('Stop', { stop_hook_active: true, last_assistant_message: 'Review completed.' }))
      .decision,
    undefined,
  );
  assert.equal((await f.task())?.closed, true);
  await f.hook('UserPromptSubmit', { prompt_id: 'prompt-2', prompt: 'Edit src/main.ts again.' });
  assert.equal((await f.active('prompt-2')).writes.length, 0);
});

test('补充请求沿用起点并收窄范围，缺标识的新提交暂停旧请求', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Implement the feature in src.' });
  const baseline = (await f.active()).createdAt;
  await f.hook('UserPromptSubmit', { prompt_id: 'prompt-2', prompt: 'Continue: edit src/main.ts' });
  assert.equal((await f.active()).createdAt, baseline);
  assert.equal((await f.active()).mode, 'edit');
  assert.deepEqual((await f.active()).scope, ['src/main.ts']);
  assert.equal((await f.active()).turn, 'prompt-2');
  await f.hook('UserPromptSubmit', { prompt_id: undefined, prompt: 'A different task.' });
  assert.equal((await f.active()).suspended, true);
  assert.equal(
    (
      await f.hook('Stop', {
        prompt_id: 'prompt-2',
        stop_hook_active: false,
        last_assistant_message: 'Late.',
      })
    ).decision,
    undefined,
  );
});

test('其他 Stop 钩子造成的续轮不能凭 stop_hook_active 领取动作', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Edit src/main.ts.' });
  await f.hook('PreToolUse', f.edit);
  await f.hook('PreToolUse', f.edit);
  await writeFile(join(f.workspace, 'src/main.ts'), 'export const answer = 2;\n');
  await f.hook('PostToolUse', f.edit);
  assert.equal(
    (
      await f.hook('Stop', {
        stop_hook_active: true,
        last_assistant_message: 'Unrelated continuation.',
      })
    ).decision,
    undefined,
  );
  assert.equal((await f.active()).actions?.length ?? 0, 0);
});

test('已关闭补充轮次重投不能复活请求', async (t) => {
  const f = await fixture(t);
  await f.hook('UserPromptSubmit', { prompt: 'Edit src/main.ts.' });
  await f.hook('UserPromptSubmit', {
    prompt_id: 'prompt-2',
    prompt: 'Continue: edit src/main.ts.',
  });
  await f.hook('Stop', {
    prompt_id: 'prompt-2',
    stop_hook_active: false,
    last_assistant_message: 'No changes.',
  });
  assert.equal((await f.task())?.closed, true);
  await f.hook('UserPromptSubmit', {
    prompt_id: 'prompt-2',
    prompt: 'Continue: edit src/main.ts.',
  });
  const replay = await f.task('prompt-2');
  assert.ok(!replay || replay.closed === true);
  assert.equal(
    (await f.hook('PreToolUse', { ...f.edit, prompt_id: 'prompt-2' })).hookSpecificOutput
      ?.permissionDecision,
    undefined,
  );
});
