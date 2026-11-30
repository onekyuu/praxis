import { fileURLToPath } from 'node:url';
import { validPath } from './paths.js';
import type { Mode } from './task-types.js';

interface Authorization {
  mode: Mode;
  scope: string[];
  allowFix: boolean;
}

export function requestAuthorization(prompt: string): Authorization {
  const text = prompt.trim().replace(/^(?:please\s+|请(?:帮我)?\s*)/i, '');
  const reviewVerb = /^(?:review\b|audit\b|审查|审阅|检查差异|[/$]?(?:praxis:)?source-review\b)/i;
  const review = reviewVerb.test(text);
  const editVerb =
    /^(?:(?:fix|edit|modify|update|implement|add|create|remove|delete|rename|refactor|change|write|build|format)\b|修复|修正|编辑|修改|更新|实现|新增|添加|创建|删除|重命名|重构|编写|格式化)/i;
  if (
    !review &&
    (!editVerb.test(text) ||
      /[?？]|只读|不要(?:写|改|修改)|不允许修改|read.only|do not (?:edit|write|change)|without (?:editing|writing)/i.test(
        text,
      ))
  )
    return { mode: 'question', scope: [], allowFix: false };

  // Only a direct instruction whose complete object is one relative filename gives
  // an automatic correction a machine-checkable write boundary.
  const object = text
    .replace(review ? reviewVerb : editVerb, '')
    .trim()
    .replace(/\s+(?:without editing|read[- ]only)[.!]?$/i, '')
    .trim();
  const match = /^`?((?:[\w.-]+\/)*[\w-]+\.[\w-]+)`?[。!！.]?$/u.exec(object);
  const path = match?.[1];
  const bounded = path !== undefined && validPath(path);
  if (review) {
    const allChanges =
      /^(?:(?:all |the |current )*(?:changes|diff)|当前(?:改动|差异)|全部(?:改动|差异))[.!。]?$/i.test(
        object,
      );
    return { mode: 'review', scope: bounded ? [path] : allChanges ? ['.'] : [], allowFix: false };
  }
  return { mode: 'edit', scope: bounded ? [path] : ['.'], allowFix: bounded };
}

interface HookIdentity {
  workspace: string;
  session: string;
  root: string;
  turn: string;
  actor: string;
}

export function recordCommand(context: HookIdentity): string {
  const quote = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";
  const entry = fileURLToPath(new URL('./record.mjs', import.meta.url));
  return 'PRAXIS_HOOK_CONTEXT=' + quote(JSON.stringify(context)) + ' node ' + quote(entry);
}

export async function runHostHook(
  handle: (input: Record<string, unknown>) => Promise<unknown>,
): Promise<void> {
  // Returning no permission decision leaves the host's normal approval flow intact.
  let output: unknown = {};
  try {
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of process.stdin) {
      bytes += chunk.length;
      if (bytes > 1024 * 1024) throw new Error('钩子输入超过单次限额');
      chunks.push(chunk);
    }
    const input: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (input && typeof input === 'object' && !Array.isArray(input))
      output = await handle(input as Record<string, unknown>);
  } catch {
    output = { systemMessage: 'Praxis 无法处理本次钩子输入，自动指导和审查覆盖未知。' };
  }
  console.log(JSON.stringify(output ?? {}));
}
