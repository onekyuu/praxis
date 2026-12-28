import { codexEvents, spawnedActor } from './codex-logs.mjs';
import { claudeEvents } from './claude-logs.mjs';
import { createReadStream } from 'node:fs';
import { glob } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { createGunzip, createZstdDecompress } from 'node:zlib';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

async function* linesOf(file, dir) {
  const source = createReadStream(resolve(dir, file));
  const decoder = file.endsWith('.zst') ? createZstdDecompress() : file.endsWith('.gz') ? createGunzip() : null;
  if (decoder) source.on('error', error => decoder.destroy(error));
  const stream = decoder ? source.pipe(decoder) : source;
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  try {
    yield* lines;
  } finally {
    lines.close();
    decoder?.destroy();
    source.destroy();
  }
}

async function readEvents(file, dir, host, gaps) {
  const events = [];
  let history = [];
  let actor, turn, childActor, inherited = false, index = 0;
  for await (const line of linesOf(file, dir)) {
    index++;
    if (!line.trim()) continue;
    let raw;
    try { raw = JSON.parse(line); }
    catch { gaps.push(`日志 ${file}:${index} 无法解析，此处覆盖未知`); continue; }
    if (host === 'claude') actor = raw.agentId ?? file.match(/[/\\]subagents[/\\]agent-([^/\\]+)\.jsonl$/)?.[1] ?? raw.sessionId;
    if (host === 'codex' && raw.type === 'session_meta') {
      if (!actor && raw.payload.source?.subagent?.thread_spawn) childActor = raw.payload.id;
      actor = raw.payload.id;
      inherited = Boolean(childActor && actor !== childActor);
    }
    // A forked rollout can replay its parent's history after the child's own header.
    let inheritedContext;
    if (inherited && raw.type === 'event_msg' && raw.payload?.type === 'thread_settings_applied' &&
        raw.payload.thread_id === childActor) {
      actor = childActor;
      turn = undefined;
      inherited = false;
      inheritedContext = codexEvents(history);
      history = [];
    }
    if (inherited) {
      history.push({ actor, ref: file + ':' + index, raw });
      continue;
    }
    if (raw.type === 'turn_context' || raw.payload?.type === 'task_started') turn = raw.payload.turn_id;
    events.push({ host, actor, turn: raw.payload?.turn_id ?? turn, ref: file + ':' + index, time: raw.timestamp, raw, inheritedContext });
  }
  if (inherited) gaps.push(`子线程日志 ${file} 缺少恢复实际线程的边界，后续执行与用量未知`);
  return events;
}

async function discover(manifest, dir, gaps, filesByActor) {
  const claude = manifest.host === 'claude';
  const dataDir = manifest.dataDir ?? (claude ? process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude') :
    process.env.CODEX_HOME || join(homedir(), '.codex'));
  const pattern = claude ? ['projects/*/*.jsonl', 'projects/*/*/subagents/agent-*.jsonl'] :
    '{sessions,archived_sessions}/**/rollout-*.jsonl{,.zst,.gz}';
  const files = [];
  for await (const file of glob(pattern, { cwd: resolve(dir, dataDir) })) {
    if (claude && (basename(dirname(file)) === 'subagents' ?
        basename(dirname(dirname(file))) !== manifest.root : basename(file, '.jsonl') !== manifest.root)) continue;
    files.push(join(dataDir, file));
  }
  if (claude) return files.sort();

  // Inspect only headers until a rollout is associated with the root.
  const headers = [];
  for (const file of files) {
    try {
      for await (const line of linesOf(file, dir)) {
        if (!line.trim()) continue;
        const meta = JSON.parse(line);
        if (meta.type === 'session_meta') headers.push({ file, id: meta.payload.id, time: meta.timestamp, spawn: meta.payload.source?.subagent?.thread_spawn });
        break;
      }
    } catch (error) {
      if (basename(file).includes(manifest.root)) gaps.push(`根日志 ${file} 无法读取，覆盖未知（${error.code ?? error.message}）`);
    }
  }
  const actors = new Set([manifest.root]);
  const start = Date.parse(manifest.start);
  const end = manifest.end ? Date.parse(manifest.end) : Infinity;
  for (const { id, file } of headers) {
    if (!filesByActor.has(id)) filesByActor.set(id, []);
    filesByActor.get(id).push(file);
  }
  for (const actor of actors) {
    for (const { id, time, spawn } of headers) {
      if (spawn?.parent_thread_id === actor && Date.parse(time) >= start && Date.parse(time) <= end &&
          !(actor === manifest.root && manifest.turn && spawn.parent_turn_id && manifest.turn !== spawn.parent_turn_id)) actors.add(id);
    }
  }
  return headers.filter(h => actors.has(h.id)).map(h => h.file).sort();
}

function isEnd(event) {
  const { raw } = event;
  return raw.type === 'event_msg' && raw.payload?.type === 'task_complete' ||
    raw.type === 'assistant' && ['end_turn', 'stop_sequence'].includes(raw.message?.stop_reason) ||
    raw.type === 'system' && raw.subtype === 'turn_duration';
}

export async function loadRun(manifest, dir) {
  const events = [];
  const gaps = [];
  const filesByActor = new Map();
  const files = new Set(manifest.logs ?? await discover(manifest, dir, gaps, filesByActor));
  const start = Date.parse(manifest.start);
  const end = manifest.end ? Date.parse(manifest.end) : Infinity;
  const inWindow = e => Date.parse(e.time) >= start && Date.parse(e.time) <= end;
  for (const file of files) {
    try {
      const rows = await readEvents(file, dir, manifest.host, gaps);
      for (const event of rows) events.push(event);
      if (filesByActor.size) {
        for (const event of codexEvents(rows.filter(inWindow))) {
          for (const child of filesByActor.get(spawnedActor(event)) ?? []) files.add(child);
        }
      }
    } catch (error) {
      gaps.push(`日志 ${file} 无法读取（${error.code ?? error.message}），覆盖未知`);
    }
  }
  let window = events.filter(inWindow).sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  if (!manifest.end && manifest.host === 'claude') {
    let active = false;
    const next = window.findIndex(({ actor, raw }) => {
      if (actor !== manifest.root) return false;
      const content = raw.message?.content;
      const request = raw.type === 'user' && !raw.isMeta &&
        (typeof content === 'string' || Array.isArray(content) && content.some(b => b.type === 'text') && !content.some(b => b.type === 'tool_result'));
      if (request && active) return true;
      if (request || raw.type === 'assistant') active = true;
      return false;
    });
    if (next >= 0) window = window.slice(0, next);
  }
  if (!manifest.end && manifest.host === 'codex') {
    const turn = manifest.turn ?? window.find(e => e.actor === manifest.root && e.turn)?.turn;
    const first = window.findIndex(e => e.actor === manifest.root && e.turn === turn);
    if (manifest.turn && first >= 0 && window.slice(0, first).some(e => e.actor === manifest.root && e.turn))
      window = window.slice(first);
    const next = window.findIndex(e => e.actor === manifest.root && e.turn && e.turn !== turn);
    if (next >= 0) window = window.slice(0, next);
  }
  if (!manifest.end && manifest.host === 'codex') {
    const finish = window.findIndex(e => e.actor === manifest.root && e.raw.type === 'event_msg' && e.raw.payload?.type === 'task_complete');
    if (finish >= 0) window = window.slice(0, finish + 1);
  }
  if (!manifest.end && manifest.host === 'claude') {
    const finish = window.findIndex(e => e.actor === manifest.root && isEnd(e));
    if (finish >= 0) {
      const id = window[finish].raw.message?.id;
      const last = id ? window.findLastIndex(e => e.actor === manifest.root && e.raw.message?.id === id) : finish;
      window = window.slice(0, last + 1);
    }
  }
  const actors = new Set([manifest.root]);
  for (const event of window) {
    const spawn = event.raw.payload?.source?.subagent?.thread_spawn;
    if (spawn && actors.has(spawn.parent_thread_id) &&
        !(spawn.parent_thread_id === manifest.root && manifest.turn && spawn.parent_turn_id && spawn.parent_turn_id !== manifest.turn)) {
      actors.add(event.actor);
    }
  }
  let selected;
  if (manifest.host === 'claude') selected = claudeEvents(window, manifest.root, gaps);
  else {
    const paired = codexEvents(window.filter(e => !(e.actor === manifest.root && manifest.turn && e.turn && e.turn !== manifest.turn)));
    const present = new Set(paired.map(event => event.actor));
    for (const actor of actors) {
      const local = paired.filter(event => event.actor === actor);
      for (const event of local) {
        const id = spawnedActor(event);
        if (!id && event.call?.name?.split('.').at(-1) === 'spawn_agent' && event.result === undefined) {
          const resolved = local.some(next => (next.call?.id === event.call.id ||
            next.raw.payload?.item?.id === event.call.id) && (spawnedActor(next) || next.success === false));
          if (!resolved) gaps.push(`委派 ${event.ref} 未能关联实际执行者，子线程证据未知`);
        }
        if (!id) continue;
        actors.add(id);
        if (!present.has(id)) gaps.push(`缺少子线程 ${id}（委派见 ${event.ref}），写入者证据未知`);
      }
    }
    selected = paired.filter(e => actors.has(e.actor));
  }
  const root = selected.filter(e => e.actor === manifest.root);
  if (!root.length) gaps.push(`根会话 ${manifest.root} 在本场没有可确认的记录，覆盖未知`);
  else if (!root.some(isEnd)) {
    gaps.push(`缺少根会话结束事件，最后可确认位置 ${root.at(-1).ref}，之后的覆盖和用量完整性未知`);
  }
  const baselines = new Map();
  const firstTurns = new Map();
  for (const event of selected) {
    if (!firstTurns.has(event.actor) && event.turn) firstTurns.set(event.actor, event.turn);
  }
  const turnStart = manifest.turn && root.find(event => event.turn === manifest.turn);
  for (const event of events) {
    const boundary = event.actor === manifest.root && turnStart ? Date.parse(turnStart.time) : start;
    if (manifest.host !== 'codex' || !actors.has(event.actor) || !(Date.parse(event.time) < boundary)) continue;
    const count = event.raw.payload?.type === 'token_count' && event.raw.payload.info?.total_token_usage;
    const context = event.raw.type === 'turn_context' && event.turn && event.turn === firstTurns.get(event.actor);
    if (!count && !context) continue;
    const key = JSON.stringify([event.actor, event.raw.type]);
    if (!baselines.has(key) || Date.parse(baselines.get(key).time) <= Date.parse(event.time)) baselines.set(key, { ...event, baseline: true });
  }
  const preceding = [...baselines.values()].sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  return { events: [...preceding, ...selected], gaps };
}
