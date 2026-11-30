import { createHash, randomUUID } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import { processEvent } from './events.js';
import { recordCommand, requestAuthorization } from './host-input.js';
import { validPath } from './paths.js';
import { validId } from './requests.js';
import { transact, type ClosedTask } from './store.js';
import type { HookEvent, HookOptions, HookResult, Task } from './task-types.js';

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function gap(message: string) {
  return { systemMessage: `Praxis：${message}；保留宿主原权限处理。` };
}

function feedback(result: HookResult) {
  return result.gaps?.length ? gap(result.gaps.join('；')) : {};
}

function denyFix() {
  return {
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason:
        'Praxis：自动修正的授权、范围或交付版本已失效，停止该动作并交付已有报告及缺口。',
    },
  };
}

async function canonicalPath(path: string): Promise<string> {
  return realpath(path).catch(async (error: unknown) => {
    if (!object(error) || error.code !== 'ENOENT') throw error;
    return join(await canonicalPath(dirname(path)), basename(path));
  });
}

async function target(input: Record<string, unknown>, workspace: string) {
  if (!object(input.tool_input) || typeof input.tool_input.file_path !== 'string') return;
  const path = input.tool_input.file_path;
  if (!isAbsolute(path)) return;
  const canonical = await canonicalPath(path);
  const local = relative(workspace, canonical);
  if (!validPath(local) || local === '.') return;
  const fields = input.tool_input;
  let edits: HookEvent['edits'];
  if (
    input.tool_name === 'Edit' &&
    typeof fields.old_string === 'string' &&
    typeof fields.new_string === 'string'
  ) {
    edits = [{ path: local, before: fields.old_string, after: fields.new_string }];
  } else if (input.tool_name === 'Write' && typeof fields.content === 'string') {
    const info = await stat(canonical).catch((error: unknown) => {
      if (!object(error) || error.code !== 'ENOENT') throw error;
    });
    if (!info) edits = [{ path: local, before: '', after: fields.content, change: 'added' }];
    else if (info.isFile() && info.size <= 1024 * 1024) {
      edits = [{ path: local, before: await readFile(canonical, 'utf8'), after: fields.content }];
    }
  }
  return { targets: [{ path: local, module: dirname(local) }], edits };
}

// 原生 prompt_id / agent_id 是关联依据；transcript 异步落盘，不用于猜测请求或写入者。
export async function handleClaudeCodeHook(input: Record<string, unknown>) {
  const name = input.hook_event_name;
  if (
    ![
      'UserPromptSubmit',
      'PreToolUse',
      'PostToolUse',
      'PostToolUseFailure',
      'SubagentStart',
      'SubagentStop',
      'Stop',
    ].includes(String(name))
  )
    return {};
  if (!validId(input.session_id) || typeof input.cwd !== 'string' || !isAbsolute(input.cwd)) {
    return gap('缺少可核实的请求标识或工作区');
  }
  if (input.agent_id !== undefined && !validId(input.agent_id)) return gap('无法确认实际执行者');
  const workspace = await realpath(input.cwd);
  const session = `claude-code:${input.session_id}`;
  const actor = input.agent_id ?? 'main';
  if (typeof actor !== 'string') return gap('无法确认实际执行者');
  const options: HookOptions = { stateDir: process.env.PRAXIS_STATE_DIR };
  const found = await transact<Task | ClosedTask, { task?: Task; closed: boolean }>(
    { workspace, session },
    options,
    (state) => {
      const direct = validId(input.prompt_id) ? state.tasks[input.prompt_id] : undefined;
      const active = state.active ? state.tasks[state.active] : undefined;
      return {
        task: active && !active.closed ? active : undefined,
        closed: direct?.closed === true,
      };
    },
  );
  if ('status' in found) return feedback(found);
  const task = found.task;
  if (!validId(input.prompt_id)) {
    if (name === 'UserPromptSubmit' && actor === 'main' && task) {
      await processEvent(
        {
          workspace,
          session,
          root: task.root,
          turn: randomUUID(),
          actor,
          type: 'request',
          relation: 'unknown',
        },
        options,
      );
    }
    return gap('缺少可核实的请求标识');
  }
  const prompt = input.prompt_id;
  const context = { workspace, session, root: task?.root ?? prompt, turn: prompt, actor };
  const send = (type: string, event: Partial<HookEvent> = {}) =>
    processEvent({ ...context, type, ...event }, options);

  if (name === 'UserPromptSubmit') {
    if (actor !== 'main' || typeof input.prompt !== 'string') return gap('无法确认主请求');
    if (found.closed) return {};
    const newRequest = /^(?:new (?:task|request)\s*:|新的?(?:任务|请求)\s*[:：])\s*/i;
    const supplement = /^(?:continue\b|also\b|继续|补充)\s*[:：,，]?\s*/i;
    const authorization = requestAuthorization(
      input.prompt.trim().replace(newRequest, '').replace(supplement, ''),
    );
    let relation = 'new';
    if (task && !task.turns.includes(prompt)) {
      if (newRequest.test(input.prompt.trim())) {
        context.root = prompt;
      } else if (supplement.test(input.prompt.trim())) {
        relation = 'supplement';
      } else relation = 'unknown';
    }
    const result = await send('request', { ...authorization, relation });
    if (result.status !== 'registered' && result.status !== 'duplicate') return feedback(result);
    return {
      hookSpecificOutput: { hookEventName: name, additionalContext: recordCommand(context) },
    };
  }
  if (!task || found.closed || task.turn !== prompt || task.suspended)
    return gap('当前请求关联已过期或不明确');
  if (name === 'SubagentStart') {
    if (!validId(input.agent_id)) return gap('子任务缺少执行者标识');
    const result = await send('delegate', {
      actor: task.actor,
      worker: actor,
      delegationId: actor,
    });
    if (result.status !== 'registered' && result.status !== 'duplicate') return feedback(result);
    return {
      hookSpecificOutput: { hookEventName: name, additionalContext: recordCommand(context) },
    };
  }
  if (
    actor !== task.actor &&
    !task.workers.some((worker) => worker.actor === actor && worker.workspace === workspace)
  )
    return gap('无法核实子任务与请求的关联');
  if (name === 'SubagentStop') {
    if (!validId(input.agent_id)) return gap('子任务缺少执行者标识');
    // 子任务停止仅回传，绝不以主会话身份调用 stop 或领取动作。
    const result = await send('summary');
    return result.summary
      ? { systemMessage: `Praxis：${JSON.stringify(result.summary)}` }
      : feedback(result);
  }
  if (name === 'Stop') {
    if (actor !== task.actor) return gap('只有原主请求可继续派发');
    if (input.stop_hook_active === true && !task.tokens.length)
      return gap('无法确认该续轮来自 Praxis 待办');
    const eventId = createHash('sha256')
      .update(JSON.stringify([prompt, input.stop_hook_active, input.last_assistant_message]))
      .digest('hex');
    const result = await send('stop', { eventId });
    if (result.dispatch) {
      const skill =
        result.dispatch.phase === 'fix' ? '按原授权处理发现' : '调用 praxis:source-review';
      return {
        decision: 'block',
        reason: `Praxis：${skill}，只执行以下已领取动作，再交付实际覆盖及缺口。\n${recordCommand(context)}\n${JSON.stringify(result.dispatch)}`,
      };
    }
    return result.summary
      ? { systemMessage: `Praxis：${JSON.stringify(result.summary)}` }
      : feedback(result);
  }
  if (!['Edit', 'Write'].includes(String(input.tool_name)) || !validId(input.tool_use_id))
    return {};
  if (name === 'PreToolUse') {
    const action = task.actions?.find(
      (a) => a.phase === 'fix' && a.status === 'pending' && a.executor === actor,
    );
    const parsed = await target(input, workspace).catch(() => undefined);
    if (!parsed) return action ? denyFix() : gap('无法解析写入路径');
    const result = await send('pre-edit', {
      ...parsed,
      callId: input.tool_use_id,
      ...(action && { actionId: action.id }),
    });
    if (action && result.status !== 'registered' && result.status !== 'duplicate') return denyFix();
    if (result.remind?.length)
      return {
        hookSpecificOutput: {
          hookEventName: name,
          permissionDecision: 'deny',
          permissionDecisionReason: `Praxis：首次修改 ${result.remind.join('、')} 前调用 praxis:source-guidance，将适用条款正文交给当前写入者。完成后重试原工具。\n${recordCommand(context)}`,
        },
      };
    return feedback(result);
  }
  const result = await send('post-edit', {
    callId: input.tool_use_id,
    success: name === 'PostToolUse',
  });
  if (name === 'PostToolUseFailure' && input.is_interrupt === true && actor === task.actor)
    await send('interrupt');
  return feedback(result);
}
