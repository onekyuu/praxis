import { processEvent } from './events.js';

const operations = new Set(['guidance', 'claim', 'check-action', 'report', 'disposition']);

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function record() {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 1024 * 1024) return { status: 'unavailable', gaps: ['登记内容超过单次输入限额'] };
    chunks.push(chunk);
  }
  const input: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!object(input) || typeof input.type !== 'string' || !operations.has(input.type))
    return { status: 'unavailable', gaps: ['未知的 Skill 登记操作'] };
  const host: unknown = JSON.parse(process.env.PRAXIS_HOOK_CONTEXT ?? '{}');
  if (!object(host)) return { status: 'unavailable', gaps: ['缺少宿主请求关联'] };
  for (const field of ['workspace', 'session', 'root', 'turn', 'actor']) {
    if (input[field] !== undefined && input[field] !== host[field]) return { status: 'conflict' };
  }
  const { workspace, session, root, turn, actor } = host;
  if (
    typeof workspace !== 'string' ||
    typeof session !== 'string' ||
    typeof root !== 'string' ||
    typeof turn !== 'string' ||
    typeof actor !== 'string'
  ) {
    return { status: 'unavailable', gaps: ['缺少宿主请求关联'] };
  }
  return processEvent(
    { ...input, type: input.type, workspace, session, root, turn, actor },
    { stateDir: process.env.PRAXIS_STATE_DIR },
  );
}

try {
  console.log(JSON.stringify(await record()));
} catch (error) {
  console.log(
    JSON.stringify({
      status: 'unavailable',
      gaps: [error instanceof Error ? error.message : String(error)],
    }),
  );
}
