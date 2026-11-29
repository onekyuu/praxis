const content = value => typeof value === 'string' ? value :
  (Array.isArray(value) ? value.filter(b => b.type === 'text').map(b => b.text).join('\n') : '');

export function claudeEvents(rows, root, gaps) {
  const sessions = new Map();
  for (const event of rows) {
    if (event.raw.sessionId !== root) continue;
    const events = sessions.get(event.actor) ?? [];
    sessions.set(event.actor, events);
    events.push(event);
  }
  const selected = [];
  const actors = new Map([[root, null]]);
  for (const [actor, origin] of actors) {
    if (origin && !sessions.has(actor)) gaps.push(`缺少子会话 ${actor}（委派见 ${origin}），写入者证据未知`);
    const calls = new Map();
    const unresolved = new Map();
    for (const event of sessions.get(actor) ?? []) {
      const { raw } = event;
      const parts = Array.isArray(raw.message?.content) ? raw.message.content : [];
      let emitted = false;
      for (const part of parts) {
        if (part.type === 'tool_use' && raw.type === 'assistant') {
          const call = { name: part.name, args: part.input, ref: event.ref, id: part.id };
          calls.set(part.id, call);
          if (['Agent', 'Task'].includes(part.name)) unresolved.set(part.id, event.ref);
          selected.push({ ...event, call });
          emitted = true;
        }
        if (part.type === 'tool_result' && raw.type === 'user') {
          const call = calls.get(part.tool_use_id);
          const result = content(part.content);
          if (call) selected.push({ ...event, call, result, success: part.is_error !== true });
          else selected.push(event);
          emitted = true;
          if (call && ['Agent', 'Task'].includes(call.name)) {
            const id = raw.toolUseResult?.agentId ?? result.match(/\bagentId:\s*([\w-]+)/i)?.[1];
            if (id && !part.is_error) actors.set(id, event.ref);
            if (id || part.is_error) unresolved.delete(call.id);
          }
        }
      }
      if (raw.type === 'progress' && ['Agent', 'Task'].includes(calls.get(raw.parentToolUseID)?.name) && raw.data?.agentId) {
        actors.set(raw.data.agentId, event.ref);
        unresolved.delete(raw.parentToolUseID);
      }
      if (!emitted) selected.push(event);
    }
    for (const ref of unresolved.values()) gaps.push(`委派 ${ref} 未能关联实际执行者，写入者证据未知`);
  }
  return selected.sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
}
