import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { zstdCompressSync } from 'node:zlib';
import { loadRun } from '../../../experiments/evaluators/process/logs.mjs';

const cli = fileURLToPath(
  new URL('../../../experiments/evaluators/process/report.mjs', import.meta.url),
);
const time = (second) => new Date(Date.UTC(2026, 10, 29, 0, 0, second)).toISOString();
const row = (second, type, payload) => ({ timestamp: time(second), type, payload });
const meta = (id, second = 0, source = 'cli') => row(second, 'session_meta', { id, source });
const message = (second, text) =>
  row(second, 'response_item', {
    type: 'message',
    role: 'user',
    content: [{ type: 'input_text', text }],
  });
const end = (second, turn_id = 'one') =>
  row(second, 'event_msg', { type: 'task_complete', turn_id });
const manifest = {
  host: 'codex',
  version: '1.0',
  root: 'parent',
  start: time(1),
  end: time(3),
  modules: [{ path: 'src/catalog.ts' }],
  logs: ['parent.jsonl'],
};

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'praxis-process-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
async function writeLog(dir, path, rows) {
  await mkdir(dirname(join(dir, path)), { recursive: true });
  await writeFile(join(dir, path), rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
}

test('报告定位到本场根会话、模块及原始事件', async (t) => {
  const dir = await fixture(t);
  await writeLog(dir, 'parent.jsonl', [meta('parent'), message(1, '核对目录'), end(3)]);
  await writeFile(join(dir, 'run.json'), JSON.stringify(manifest));
  const run = spawnSync(process.execPath, [cli, join(dir, 'run.json'), join(dir, 'out')], {
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  const report = await readFile(join(dir, 'out/process.md'), 'utf8');
  assert.match(report, /parent/);
  assert.match(report, /src\/catalog\.ts/);
  assert.match(report, /parent\.jsonl:2/);
});

test('边界之前及之后的独立请求不入账', async (t) => {
  const dir = await fixture(t);
  await writeLog(dir, 'parent.jsonl', [
    meta('parent'),
    message(0, '旧请求'),
    message(1, '本场请求'),
    end(3),
    message(4, '下一请求'),
  ]);
  const run = await loadRun(manifest, dir);
  assert.deepEqual(
    run.events.map((e) => e.ref),
    ['parent.jsonl:3', 'parent.jsonl:4'],
  );
});

const childMeta = (id, parent, second, parent_turn_id = 'one') =>
  meta(id, second, { subagent: { thread_spawn: { parent_thread_id: parent, parent_turn_id } } });

test('Codex 子线程内嵌的父线程历史不计入子线程工作或用量', async (t) => {
  const dir = await fixture(t);
  await writeLog(dir, 'parent.jsonl', [meta('parent'), message(1, '委派'), end(3)]);
  const inherited = [
    childMeta('worker', 'parent', 2),
    meta('parent', 2),
    message(2, '复制的历史'),
    row(2, 'event_msg', { type: 'token_count', info: { total_token_usage: {} } }),
  ];
  const run = async (rows) => {
    await writeLog(dir, 'worker.jsonl', rows);
    return loadRun({ ...manifest, logs: ['parent.jsonl', 'worker.jsonl'] }, dir);
  };
  const partial = await run(inherited);
  assert.ok(partial.gaps.some((gap) => gap.includes('worker.jsonl')));
  const complete = await run([
    ...inherited,
    row(2, 'event_msg', { type: 'thread_settings_applied', thread_id: 'worker' }),
    message(2, '子线程执行'),
  ]);
  assert.deepEqual(
    complete.events
      .filter((event) => event.ref.startsWith('worker.jsonl'))
      .map((event) => [event.ref, event.actor]),
    [
      ['worker.jsonl:1', 'worker'],
      ['worker.jsonl:5', 'worker'],
      ['worker.jsonl:6', 'worker'],
    ],
  );
  assert.deepEqual(complete.gaps, []);
});

test('Codex 只纳入本轮根线程和关联子线程', async (t) => {
  const dir = await fixture(t);
  await writeLog(dir, 'parent.jsonl', [
    meta('parent'),
    row(1, 'event_msg', { type: 'task_started', turn_id: 'one' }),
    message(1, '委派'),
    end(3),
  ]);
  await writeLog(dir, 'worker.jsonl', [childMeta('worker', 'parent', 2), message(2, '子工作')]);
  await writeLog(dir, 'stale.jsonl', [
    childMeta('stale', 'parent', 0, 'old'),
    message(2, '旧委派继续运行'),
  ]);
  await writeLog(dir, 'other.jsonl', [meta('other'), message(2, '同时发生')]);
  const run = await loadRun(
    {
      ...manifest,
      turn: 'one',
      logs: ['other.jsonl', 'stale.jsonl', 'worker.jsonl', 'parent.jsonl'],
    },
    dir,
  );
  assert.deepEqual(
    run.events.map((e) => e.actor),
    ['parent', 'parent', 'worker', 'worker', 'parent'],
  );
});

test('自定义客户端目录发现本场 rollout', async (t) => {
  const dir = await fixture(t);
  const path = 'custom/sessions/2026/11/29/rollout-r.jsonl';
  await writeLog(dir, path, [meta('parent'), message(2, '来自自定义目录'), end(3)]);
  const run = await loadRun({ ...manifest, logs: undefined, dataDir: 'custom' }, dir);
  assert.ok(run.events.some((e) => e.ref === path + ':2'));
});

test('归档中可读取压缩的 Codex rollout 并保留原始行号', async (t) => {
  const dir = await fixture(t);
  const archive = 'custom/archived_sessions/rollout-z.jsonl.zst';
  await mkdir(join(dir, 'custom/archived_sessions'), { recursive: true });
  const rows = [meta('parent'), message(1, '归档任务'), end(3)].map(JSON.stringify).join('\n');
  await writeFile(join(dir, archive), zstdCompressSync(rows));
  const run = await loadRun({ ...manifest, logs: undefined, dataDir: 'custom' }, dir);
  assert.ok(run.events.some((e) => e.ref === archive + ':2'));
});

test('缺失结束时保留最后可确认的位置和完整性缺口', async (t) => {
  const dir = await fixture(t);
  await writeLog(dir, 'parent.jsonl', [meta('parent'), message(1, '已确认')]);
  const run = await loadRun(manifest, dir);
  assert.deepEqual(
    run.events.map((e) => e.ref),
    ['parent.jsonl:2'],
  );
  assert.match(run.gaps.join('\n'), /结束.*parent\.jsonl:2/);
});

const cl = (second, type, content, extra = {}) => ({
  timestamp: time(second),
  sessionId: 'parent',
  type,
  message: { role: type, content },
  ...extra,
});
const use = (id, name, input) => ({ type: 'tool_use', id, name, input });
const result = (id, content, is_error = false) => ({
  type: 'tool_result',
  tool_use_id: id,
  content,
  is_error,
});
const claudeRoot = [
  cl(1, 'assistant', [
    use('delegate', 'Agent', { prompt: '修改 A' }),
    use('dup', 'Read', { file_path: 'root' }),
  ]),
  cl(3, 'user', [result('delegate', 'done')], { toolUseResult: { agentId: 'worker' } }),
  cl(3, 'assistant', [], {
    message: {
      role: 'assistant',
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: '完毕' }],
    },
  }),
];
const childFile = 'parent/subagents/agent-worker.jsonl';
test('Claude 委派按执行者和调用 ID 配对工具返回', async (t) => {
  const dir = await fixture(t);
  await writeLog(dir, 'parent.jsonl', claudeRoot);
  await writeLog(dir, childFile, [
    cl(2, 'assistant', [use('dup', 'Edit', { file_path: 'A' })], { agentId: 'worker' }),
    cl(2, 'user', [result('dup', '修改成功'), result('orphan', '无调用')], { agentId: 'worker' }),
  ]);
  await writeLog(dir, 'parent/subagents/agent-unrelated.jsonl', [
    cl(2, 'assistant', [], { agentId: 'unrelated' }),
  ]);
  const run = await loadRun(
    {
      ...manifest,
      host: 'claude',
      logs: ['parent.jsonl', childFile, 'parent/subagents/agent-unrelated.jsonl'],
    },
    dir,
  );
  const pairs = run.events.filter((e) => e.call && typeof e.result === 'string');
  assert.deepEqual(
    pairs.map((e) => [e.actor, e.call.name, e.call.ref, e.result, e.success]),
    [
      ['worker', 'Edit', childFile + ':1', '修改成功', true],
      ['parent', 'Agent', 'parent.jsonl:1', 'done', true],
    ],
  );
  assert.ok(!run.events.some((e) => e.actor === 'unrelated'));
  assert.deepEqual(run.gaps, []);
});

test('缺少委派子会话保留写入者未知及委派证据位置', async (t) => {
  const dir = await fixture(t);
  await writeLog(dir, 'parent.jsonl', claudeRoot);
  const run = await loadRun({ ...manifest, host: 'claude' }, dir);
  assert.match(run.gaps.join('\n'), /worker.*parent\.jsonl:2.*未知/);
});

test('Codex 只配对实际执行者的工具调用和返回', async (t) => {
  const dir = await fixture(t);
  const call = (type, fields) => row(2, 'response_item', { type, ...fields });
  const patch = '*** Begin Patch\n*** Update File: src/catalog.ts\n@@\n-a\n+b\n*** End Patch';
  await writeLog(dir, 'parent.jsonl', [
    meta('parent'),
    call('function_call', {
      call_id: 'shell',
      name: 'exec_command',
      arguments: '{"cmd":"cat rules.md"}',
    }),
    call('function_call_output', {
      call_id: 'shell',
      output: 'Process exited with code 0\nOutput:\n规则',
    }),
    call('custom_tool_call', { call_id: 'patch', name: 'apply_patch', input: patch }),
    call('custom_tool_call_output', {
      call_id: 'patch',
      output: '{"output":"失败","metadata":{"exit_code":1}}',
    }),
    end(3),
  ]);
  const run = await loadRun(manifest, dir);
  assert.deepEqual(
    run.events
      .filter((e) => e.result !== undefined)
      .map((e) => [e.call.name, e.call.args, e.success, e.call.ref]),
    [
      ['exec_command', { cmd: 'cat rules.md' }, true, 'parent.jsonl:2'],
      ['apply_patch', patch, false, 'parent.jsonl:4'],
    ],
  );
});

test('Codex 原生执行结果定位包装调用内部的读取与成功写入', async (t) => {
  const dir = await fixture(t);
  const item = (item) => row(2, 'event_msg', { type: 'item_completed', item });
  await writeLog(dir, 'parent.jsonl', [
    meta('parent'),
    item({
      type: 'CommandExecution',
      status: 'completed',
      command: ['/bin/zsh', '-lc', 'cat rules.md'],
      aggregated_output: '规则正文',
      exit_code: 0,
    }),
    item({
      type: 'FileChange',
      status: 'completed',
      changes: { '/tmp/a.js': { type: 'update', unified_diff: '@@\n-old\n+new' } },
      stdout: '已更新',
    }),
    end(3),
  ]);
  const run = await loadRun(manifest, dir);
  const executed = run.events.filter((e) => e.call);
  assert.deepEqual(
    executed.map((e) => [e.call.name, e.result, e.success, e.ref]),
    [
      ['exec_command', '规则正文', true, 'parent.jsonl:2'],
      ['apply_patch', '已更新', true, 'parent.jsonl:3'],
    ],
  );
  assert.equal(executed[0].call.args.cmd, 'cat rules.md');
  assert.match(executed[1].call.args.patch, /Update File: \/tmp\/a\.js\n@@\n-old\n\+new/);
});

test('起点前只保留同线程最后的累计基数与本轮配置', async (t) => {
  const dir = await fixture(t);
  const count = (s, n) =>
    row(s, 'event_msg', { type: 'token_count', info: { total_token_usage: { total_tokens: n } } });
  await writeLog(dir, 'parent.jsonl', [
    meta('parent', -4),
    row(-3, 'turn_context', { turn_id: 'old', model: 'before' }),
    count(-2, 80),
    count(-1, 100),
    row(0, 'turn_context', { turn_id: 'one', model: 'model' }),
    message(1, '开始'),
    count(2, 130),
    end(3),
  ]);
  const run = await loadRun({ ...manifest, turn: 'one' }, dir);
  assert.deepEqual(
    run.events.filter((e) => e.baseline).map((e) => e.ref),
    ['parent.jsonl:4', 'parent.jsonl:5'],
  );
});

test('清单列出已丢失的子日志时仍返回主会话', async (t) => {
  const dir = await fixture(t);
  await writeLog(dir, 'parent.jsonl', claudeRoot);
  const run = await loadRun(
    { ...manifest, host: 'claude', logs: ['parent.jsonl', childFile] },
    dir,
  );
  assert.ok(run.events.some((e) => e.actor === 'parent'));
  assert.match(run.gaps.join('\n'), /agent-worker\.jsonl/);
});

test('末行截断保留之前的证据', async (t) => {
  const dir = await fixture(t);
  await writeFile(
    join(dir, 'parent.jsonl'),
    [
      JSON.stringify(meta('parent')),
      JSON.stringify(message(1, '已完成工作')),
      '{"timestamp":',
    ].join('\n'),
  );
  const run = await loadRun(manifest, dir);
  assert.deepEqual(
    run.events.map((e) => e.ref),
    ['parent.jsonl:2'],
  );
  assert.match(run.gaps.join('\n'), /parent\.jsonl:3/);
});

test('复用根会话时后续独立轮次不能补齐缺失结束', async (t) => {
  const dir = await fixture(t);
  const begin = (n, turn_id) => row(n, 'event_msg', { type: 'task_started', turn_id });
  await writeLog(dir, 'parent.jsonl', [
    meta('parent'),
    begin(1, 'first'),
    message(2, '本场'),
    begin(4, 'second'),
    message(5, '无关'),
    end(6, 'second'),
  ]);
  const run = await loadRun({ ...manifest, end: undefined }, dir);
  assert.deepEqual(
    run.events.map((e) => e.ref),
    ['parent.jsonl:2', 'parent.jsonl:3'],
  );
  assert.match(run.gaps.join('\n'), /缺少根会话结束/);
});

test('Claude 复用会话的下一条用户请求不能补齐缺失结束', async (t) => {
  const dir = await fixture(t);
  await writeLog(dir, 'parent.jsonl', [
    cl(1, 'user', '本场'),
    cl(1, 'assistant', [use('one', 'Read', { file_path: 'A' })]),
    cl(2, 'user', [result('one', '正文')]),
    cl(3, 'user', '新的请求'),
    ...claudeRoot.slice(-1),
  ]);
  const run = await loadRun({ ...manifest, host: 'claude', end: undefined }, dir);
  assert.deepEqual(
    run.events.map((e) => e.ref),
    ['parent.jsonl:1', 'parent.jsonl:2', 'parent.jsonl:3'],
  );
  assert.match(run.gaps.join('\n'), /缺少根会话结束/);
});

test('Claude 客户端目录按根会话发现主日志与委派记录', async (t) => {
  const dir = await fixture(t);
  const project = 'custom/projects/project/';
  await writeLog(dir, project + 'parent.jsonl', claudeRoot);
  await writeLog(dir, project + childFile, [cl(2, 'user', '正文', { agentId: 'worker' })]);
  const run = await loadRun(
    { ...manifest, host: 'claude', dataDir: 'custom', logs: undefined },
    dir,
  );
  assert.ok(run.events.some((e) => e.actor === 'worker' && e.ref === project + childFile + ':1'));
});

test('Codex 已返回子线程标识但缺少 rollout 时保留委派缺口', async (t) => {
  const dir = await fixture(t);
  await writeLog(dir, 'parent.jsonl', [
    meta('parent'),
    row(1, 'response_item', {
      type: 'function_call',
      name: 'spawn_agent',
      call_id: 'delegation',
      arguments: '{"message":"读取源码"}',
    }),
    row(2, 'response_item', {
      type: 'function_call_output',
      call_id: 'delegation',
      output: '{"agent_id":"worker"}',
    }),
    end(3),
  ]);
  const run = await loadRun(manifest, dir);
  assert.match(run.gaps.join('\n'), /worker.*parent\.jsonl:3.*未知/);
});

test('Claude 委派未返回身份时标明证据缺口', async (t) => {
  const dir = await fixture(t);
  await writeLog(dir, 'parent.jsonl', [claudeRoot[0], claudeRoot.at(-1)]);
  const run = await loadRun({ ...manifest, host: 'claude' }, dir);
  assert.match(run.gaps.join('\n'), /委派.*parent\.jsonl:1.*未知/);
});

test('发现客户端日志时无关线程内的损坏记录不影响本场', async (t) => {
  const dir = await fixture(t);
  const base = 'custom/sessions/';
  await writeLog(dir, base + 'rollout-parent.jsonl', [meta('parent'), message(1, '本场'), end(3)]);
  await writeFile(
    join(dir, base + 'rollout-other.jsonl'),
    JSON.stringify(meta('unrelated')) + '\n{',
  );
  const run = await loadRun({ ...manifest, logs: undefined, dataDir: 'custom' }, dir);
  assert.deepEqual(run.gaps, []);
});

test('自定义目录也能按委派返回关联缺少父标识的子线程', async (t) => {
  const dir = await fixture(t);
  const base = 'custom/sessions/';
  await writeLog(dir, base + 'rollout-parent.jsonl', [
    meta('parent'),
    row(1, 'response_item', {
      type: 'function_call',
      name: 'spawn_agent',
      call_id: 'delegate',
      arguments: '{}',
    }),
    row(2, 'response_item', {
      type: 'function_call_output',
      call_id: 'delegate',
      output: '{"agent_id":"worker"}',
    }),
    end(3),
  ]);
  await writeLog(dir, base + 'rollout-worker.jsonl', [meta('worker', 1), message(2, '子会话')]);
  const run = await loadRun({ ...manifest, logs: undefined, dataDir: 'custom' }, dir);
  assert.ok(
    run.events.some((e) => e.actor === 'worker' && e.ref.endsWith('rollout-worker.jsonl:2')),
  );
});

test('没有清单终点时以 Codex 根会话完成事件截止', async (t) => {
  const dir = await fixture(t);
  await writeLog(dir, 'parent.jsonl', [meta('parent'), message(1, '本场'), end(3)]);
  await writeLog(dir, 'worker.jsonl', [
    childMeta('worker', 'parent', 1),
    message(2, '工作中'),
    message(4, '结束后'),
  ]);
  const run = await loadRun(
    { ...manifest, end: undefined, logs: ['parent.jsonl', 'worker.jsonl'] },
    dir,
  );
  assert.ok(!run.events.some((e) => e.ref === 'worker.jsonl:3'));
  assert.ok(run.events.some((e) => e.ref === 'worker.jsonl:2'));
});

test('Claude 根会话的最终拆分响应界定结束位置', async (t) => {
  const dir = await fixture(t);
  const final = (n, text) =>
    cl(n, 'assistant', [], {
      message: {
        id: 'last',
        role: 'assistant',
        stop_reason: 'end_turn',
        content: [{ type: 'text', text }],
      },
    });
  await writeLog(dir, 'parent.jsonl', [
    ...claudeRoot.slice(0, 2),
    final(3, '第一段'),
    final(4, '第二段'),
  ]);
  await writeLog(dir, childFile, [
    cl(2, 'user', '本场', { agentId: 'worker' }),
    cl(5, 'user', '结束后', { agentId: 'worker' }),
  ]);
  const run = await loadRun(
    { ...manifest, end: undefined, host: 'claude', logs: ['parent.jsonl', childFile] },
    dir,
  );
  assert.ok(!run.events.some((e) => e.ref === childFile + ':2'));
  assert.ok(run.events.some((e) => e.ref === 'parent.jsonl:4'));
});

test('无登记数据库的一场回放共用边界，继承只证明送达，分开计算主子用量', async (t) => {
  const dir = await fixture(t);
  const body = 'Keep this exact contract.';
  const counter = (s, total_tokens) =>
    row(s, 'event_msg', { type: 'token_count', info: { total_token_usage: { total_tokens } } });
  const response = (s, id) =>
    row(s, 'token_usage_record', {
      response_id: id,
      thread_id: 'worker',
      model: 'alias',
      usage: { input_tokens: 4, output_tokens: 1, total_tokens: 5 },
    });
  await writeLog(dir, 'parent.jsonl', [
    meta('parent'),
    counter(0, 100),
    message(1, '本次请求'),
    counter(2, 130),
    end(3),
    counter(4, 900),
  ]);
  await writeLog(dir, 'worker.jsonl', [
    childMeta('worker', 'parent', 1),
    meta('parent', 1),
    message(1, body),
    counter(1, 999),
    row(1, 'event_msg', { type: 'thread_settings_applied', thread_id: 'worker' }),
    response(2, 'w'),
    response(2, 'w'),
    row(2, 'event_msg', {
      type: 'item_completed',
      item: {
        type: 'FileChange',
        status: 'completed',
        changes: { 'a.js': { type: 'add', content: 'hello' } },
      },
    }),
  ]);
  const config = {
    ...manifest,
    logs: ['parent.jsonl', 'worker.jsonl'],
    modules: [{ path: 'a.js', clauses: [{ id: 'A', version: 'v1', path: 'rules.md', body }] }],
    total: { tokens: 35, complete: true, basis: 'input+output+independent-cache', ref: 'meter:1' },
  };
  await writeFile(join(dir, 'run.json'), JSON.stringify(config));
  const out = join(dir, 'out');
  const cmd = spawnSync(process.execPath, [cli, join(dir, 'run.json'), out], { encoding: 'utf8' });
  assert.equal(cmd.status, 0, cmd.stderr);
  const [processMd, usageMd] = await Promise.all(
    ['process', 'usage'].map((name) => readFile(join(out, name + '.md'), 'utf8')),
  );
  for (const report of [processMd, usageMd]) {
    assert.match(report, /根会话 parent .*parent\.jsonl:3 → parent\.jsonl:5/);
    assert.match(report, /子会话 worker .*worker\.jsonl:1 → worker\.jsonl:8/);
  }
  assert.match(
    processMd,
    /首次成功编辑 · worker\.jsonl:8[\s\S]*编辑前收到.*继承上下文 worker\.jsonl:3[\s\S]*未主动读取/,
  );
  assert.match(usageMd, /worker \| w .*alias \| 未知 .*worker\.jsonl:6、worker\.jsonl:7/);
  assert.match(usageMd, /已知小计：35\b/);
  assert.match(usageMd, /整场总量：35/);
});

test('快照一致而全部原生日志缺失时，报告分别列出净差异与未知过程', async (t) => {
  const dir = await fixture(t);
  const config = {
    ...manifest,
    workspace: '/trial',
    reviewOnly: true,
    workspaceSnapshots: 'case.json',
  };
  const before = { index: 'abc', files: { 'a.js': 'abc' } };
  await writeFile(join(dir, 'case.json'), JSON.stringify({ ...config, before, after: before }));
  await writeFile(join(dir, 'run.json'), JSON.stringify(config));
  const out = join(dir, 'reports');
  const result = spawnSync(process.execPath, [cli, join(dir, 'run.json'), out], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const md = await readFile(join(out, 'process.md'), 'utf8');
  assert.match(md, /只读判定 · 未知/);
  assert.match(md, /工作区快照 · 最终无差异 · case.json/);
});

test('显式选择复用线程的后续轮次时取该轮前最后一笔累计读数', async (t) => {
  const dir = await fixture(t);
  const begin = (n, turn_id) => row(n, 'event_msg', { type: 'task_started', turn_id });
  const count = (n, total_tokens) =>
    row(n, 'event_msg', { type: 'token_count', info: { total_token_usage: { total_tokens } } });
  await writeLog(dir, 'parent.jsonl', [
    meta('parent'),
    begin(1, 'previous'),
    count(2, 150),
    end(3, 'previous'),
    begin(4, 'selected'),
    count(5, 155),
    end(6, 'selected'),
  ]);
  const run = await loadRun({ ...manifest, end: undefined, turn: 'selected' }, dir);
  assert.deepEqual(
    run.events.map((e) => [e.ref, Boolean(e.baseline)]),
    [
      ['parent.jsonl:3', true],
      ['parent.jsonl:5', false],
      ['parent.jsonl:6', false],
      ['parent.jsonl:7', false],
    ],
  );
});

test('Codex 委派仅返回任务名时用原生启动事件定位缺少的子日志', async (t) => {
  const dir = await fixture(t);
  const tool = row(1, 'response_item', {
    type: 'function_call',
    name: 'spawn_agent',
    call_id: 's',
    arguments: '{}',
  });
  const activity = row(2, 'event_msg', {
    type: 'item_completed',
    item: { type: 'SubAgentActivity', id: 's', kind: 'started', agent_thread_id: 'child' },
  });
  const reply = row(2, 'response_item', {
    type: 'function_call_output',
    call_id: 's',
    output: '{"task_name":"/root/worker"}',
  });
  await writeLog(dir, 'parent.jsonl', [meta('parent'), tool, activity, reply, end(3)]);
  const run = await loadRun(manifest, dir);
  assert.match(run.gaps.join('\n'), /缺少子线程 child.*parent\.jsonl:3/);
  await writeLog(dir, 'parent.jsonl', [meta('parent'), tool, reply, end(3)]);
  assert.match((await loadRun(manifest, dir)).gaps.join('\n'), /委派 parent\.jsonl:2 未能关联/);
});
