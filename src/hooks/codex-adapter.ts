import { realpath } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { processEvent } from './events.js';
import { transact, type ClosedTask } from './store.js';
import { validId } from './requests.js';
import { requestAuthorization, recordCommand } from './host-input.js';
import { codexPatch } from './codex-patch.js';
import type { HookEvent, HookOptions, HookResult, Task } from './task-types.js';

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
const marker = /\n\[praxis-continuation:([^\]\n]+)\]$/;
const warning = (message: string) => ({ systemMessage: `Praxis: ${message}` });

export async function handleCodexHook(input: Record<string, unknown>, options: HookOptions = {}) {
  if (
    !validId(input.session_id) ||
    !validId(input.turn_id) ||
    typeof input.cwd !== 'string' ||
    !isAbsolute(input.cwd)
  )
    return warning('缺少宿主请求关联，交还宿主原权限流程。');
  const workspace = await realpath(input.cwd);
  const session = `codex:${input.session_id}`,
    turn = input.turn_id;
  const actor = validId(input.agent_id) ? input.agent_id : session;
  const identity = { workspace, session, turn, actor };
  const selected = await transact<
    Task | ClosedTask,
    { root?: string; active?: string; closed?: boolean; fix?: { id: string; findingIds: string[] } }
  >(identity, options, (stored) => {
    const active = stored.active && stored.tasks[stored.active];
    const task = Object.values(stored.tasks).find(
      (item) => !item.closed && item.turns.includes(turn),
    );
    const fix =
      task && !task.closed
        ? task.actions?.find(
            (action) =>
              action.phase === 'fix' && action.status === 'pending' && action.executor === actor,
          )
        : undefined;
    return {
      closed: stored.tasks[turn]?.closed === true,
      root: task && !task.closed ? task.root : undefined,
      active: active && !active.closed ? active.root : undefined,
      fix: fix ? { id: fix.id, findingIds: fix.findingIds } : undefined,
    };
  });
  if ('status' in selected) return warning(selected.gaps.join('；'));
  let root = selected.root;
  const invoke = (type: string, fields: Partial<HookEvent> = {}) =>
    processEvent({ ...identity, root: root!, type, ...fields }, options);
  const context = () => ({ ...identity, root: root! });
  function output(result: HookResult) {
    return result.gaps?.length ? warning(result.gaps.join('；')) : {};
  }
  if (input.hook_event_name === 'UserPromptSubmit') {
    if (actor !== session || typeof input.prompt !== 'string') return warning('无法关联主请求。');
    const encoded = marker.exec(input.prompt);
    if (encoded) {
      let continuation: unknown;
      try {
        continuation = JSON.parse(Buffer.from(encoded[1], 'base64url').toString('utf8'));
      } catch {
        return warning('无效续轮标识。');
      }
      if (!object(continuation) || !validId(continuation.root) || !validId(continuation.token))
        return warning('无效续轮标识。');
      root = continuation.root;
      const result = await invoke('continue', { token: continuation.token });
      if (!['registered', 'duplicate'].includes(result.status))
        return warning('续轮标识已过期或不属于当前请求。');
      return {
        hookSpecificOutput: {
          hookEventName: 'UserPromptSubmit',
          additionalContext: recordCommand(context()),
        },
      };
    }
    if (selected.closed) return {};
    const explicitNew = /^(?:New task|新任务)[:：]\s*/i;
    const supplement = /^(?:Supplement|补充)[:：]\s*/i;
    const prompt = input.prompt.replace(explicitNew, '').replace(supplement, '');
    if (root)
      return output(
        await invoke('request', { relation: 'new', ...requestAuthorization(input.prompt) }),
      );
    if (selected.active && !explicitNew.test(input.prompt)) {
      root = selected.active;
      const relation = supplement.test(input.prompt) ? 'supplement' : 'unknown';
      const result = await invoke('request', {
        relation,
        ...(relation === 'supplement' ? requestAuthorization(prompt) : {}),
      });
      return result.status === 'registered'
        ? {
            hookSpecificOutput: {
              hookEventName: 'UserPromptSubmit',
              additionalContext: recordCommand(context()),
            },
          }
        : output(result);
    }
    root = turn;
    const result = await invoke('request', {
      relation: 'new',
      ...requestAuthorization(prompt),
    });
    if (result.status !== 'registered') return output(result);
    return {
      hookSpecificOutput: {
        hookEventName: 'UserPromptSubmit',
        additionalContext: recordCommand(context()),
      },
    };
  }
  if (!root) return warning('未关联本轮请求，交还宿主原权限流程。');
  if (input.hook_event_name === 'PreToolUse') {
    if (input.tool_name !== 'apply_patch') return {};
    if (!validId(input.tool_use_id)) return warning('缺少写入调用标识。');
    const parsed = await codexPatch(
      workspace,
      object(input.tool_input) ? input.tool_input.command : undefined,
    );
    const result = await invoke('pre-edit', {
      callId: input.tool_use_id,
      ...parsed,
      ...(selected.fix ? { actionId: selected.fix.id, findingIds: selected.fix.findingIds } : {}),
    });
    if (selected.fix && !['registered', 'duplicate'].includes(result.status))
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: 'Praxis 自动修正动作已失效或不可用，停止该动作并交付现有结果。',
        },
      };
    if (result.remind?.length)
      return {
        ...output(result),
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: `首次编辑模块 ${result.remind.join('、')}：先加载 praxis:source-guidance，取得适用正文及项目依据后重试。${recordCommand(context())}`,
        },
      };
    return output(result);
  }
  if (input.hook_event_name === 'PostToolUse') {
    if (input.tool_name !== 'apply_patch' || !validId(input.tool_use_id)) return {};
    const response = input.tool_response;
    const success = typeof response === 'string' && response.startsWith('Success.');
    return output(await invoke('post-edit', { callId: input.tool_use_id, success }));
  }
  if (input.hook_event_name === 'Interrupt') return output(await invoke('interrupt'));
  if (input.hook_event_name === 'Stop') {
    const result = await invoke('stop', { eventId: `${turn}:stop` });
    if (result.dispatch && result.token) {
      const encoded = Buffer.from(JSON.stringify({ root, token: result.token })).toString(
        'base64url',
      );
      return {
        decision: 'block',
        reason: `继续原请求 ${root}：执行 praxis:source-review 的 ${result.dispatch.phase} 动作，使用新轮次提供的登记命令，先核验再登记结果。\n${JSON.stringify(result.dispatch)}\n[praxis-continuation:${encoded}]`,
      };
    }
    return {
      ...output(result),
      ...(result.summary ? { systemMessage: `Praxis: ${JSON.stringify(result.summary)}` } : {}),
    };
  }
  return {};
}
