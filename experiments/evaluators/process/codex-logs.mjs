import { fileURLToPath } from 'node:url';

function decode(value) {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return value; }
}

function output(value) {
  const data = decode(value);
  const text = Array.isArray(data) ? data.map(block => block.text ?? '').join('\n') :
    typeof data === 'string' ? data : data?.output ?? JSON.stringify(data);
  const exit = data?.metadata?.exit_code ?? data?.exit_code ?? text?.match(/^Process exited with code (-?\d+)$/m)?.[1];
  const success = exit != null ? Number(exit) === 0 :
    /^Success\. Updated the following files:/m.test(text) ? true : null;
  return { result: text, success };
}

function nativeItem(event, item) {
  let name, args, result;
  let success = item.status === 'completed' ? true : item.status === 'failed' || item.status === 'declined' ? false : null;
  if (item.type === 'CommandExecution') {
    name = 'exec_command';
    const command = item.command ?? [];
    const cmd = command.length === 3 && /^-[a-z]*c$/.test(command[1]) ? command[2] : command.join(' ');
    args = { cmd, cwd: item.cwd?.startsWith('file:///') ? fileURLToPath(item.cwd) : item.cwd, parsed_cmd: item.parsed_cmd };
    result = item.aggregated_output ?? '';
    if (item.exit_code != null) success = item.exit_code === 0;
  } else if (item.type === 'FileChange') {
    name = 'apply_patch';
    const sections = [];
    for (const [path, change] of Object.entries(item.changes ?? {})) {
      if (change.type === 'update') sections.push('*** Update File: ' + path, change.unified_diff ?? '');
      if (change.type === 'delete') sections.push('*** Delete File: ' + path);
      if (change.type === 'add') sections.push('*** Add File: ' + path, (change.content ?? '').split('\n').map(line => '+' + line).join('\n'));
      if (change.move_path) sections.push('*** Move to: ' + change.move_path);
    }
    args = { patch: ['*** Begin Patch', ...sections, '*** End Patch'].join('\n') };
    result = [item.stdout, item.stderr].filter(Boolean).join('\n');
  } else return event;
  return { ...event, call: { name, args, ref: event.ref, id: item.id }, result, success };
}

export function codexEvents(events) {
  const calls = new Map();
  return events.map(event => {
    const part = event.raw.payload;
    if (event.raw.type === 'event_msg' && part?.type === 'item_completed' && part.item) return nativeItem(event, part.item);
    if (event.raw.type !== 'response_item' || !part?.call_id) return event;
    const key = JSON.stringify([event.actor, part.call_id]);
    if (['function_call', 'custom_tool_call'].includes(part.type)) {
      const args = part.type === 'function_call' ? decode(part.arguments) : part.input;
      const call = { name: part.name, args, ref: event.ref, id: part.call_id };
      calls.set(key, call);
      return { ...event, call };
    }
    if (['function_call_output', 'custom_tool_call_output'].includes(part.type) && calls.has(key)) {
      return { ...event, call: calls.get(key), ...output(part.output) };
    }
    return event;
  });
}

export function spawnedActor(event) {
  const item = event.raw?.payload?.item;
  if (event.raw?.type === 'event_msg' && event.raw.payload.type === 'item_completed' &&
      item?.type === 'SubAgentActivity' && item.kind === 'started') return item.agent_thread_id;
  if (event.call?.name?.split('.').at(-1) === 'spawn_agent' && event.result && event.success !== false) {
    return decode(event.result)?.agent_id;
  }
}
