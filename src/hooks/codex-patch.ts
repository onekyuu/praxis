import { realpath } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { validPath } from './paths.js';
import type { Target } from './task-types.js';
import type { WriteEdit } from './delivery.js';

async function safePath(workspace: string, path: string): Promise<string | null> {
  if (!path || path.includes('\0')) return null;
  const local = isAbsolute(path) ? relative(workspace, path) : path;
  if (!validPath(local) || local === '.') return null;
  let ancestor = resolve(workspace, local);
  for (;;) {
    try {
      const actual = await realpath(ancestor);
      const relation = relative(workspace, actual);
      return relation === '' || validPath(relation) ? local : null;
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') return null;
      const parent = dirname(ancestor);
      if (parent === ancestor) return null;
      ancestor = parent;
    }
  }
}

export async function codexPatch(workspace: string, command: unknown) {
  const targets: (Target | null)[] = [],
    edits: WriteEdit[] = [];
  if (typeof command !== 'string') return { targets, edits };
  const lines = command.trim().split('\n');
  if (lines.shift() !== '*** Begin Patch' || lines.pop() !== '*** End Patch')
    return { targets, edits };
  let path: string | null = null,
    kind = '',
    before: string[] = [],
    after: string[] = [];
  function flush() {
    if (path && (before.length || after.length || kind === 'Add')) {
      edits.push({
        path,
        before: before.length ? before.join('\n') + '\n' : '',
        after: after.length ? after.join('\n') + '\n' : '',
        ...(kind === 'Add' ? { change: 'added' } : {}),
      });
    }
    before = [];
    after = [];
  }
  for (const line of lines) {
    const header = /^\*\*\* (Add|Update|Delete) File: (.+)$/.exec(line);
    if (header) {
      flush();
      kind = header[1];
      path = await safePath(workspace, header[2]);
      targets.push(path ? { path, module: dirname(path) } : null);
    } else if (line.startsWith('*** Move to: ')) {
      // 移动仍提醒两个模块；只有完整前后内容才能认领移动片段。
      flush();
      path = await safePath(workspace, line.slice('*** Move to: '.length));
      targets.push(path ? { path, module: dirname(path) } : null);
      kind = 'Move';
    } else if (line.startsWith('@@') || line === '*** End of File') {
      flush();
    } else if (kind === 'Update' && line.startsWith('-')) before.push(line.slice(1));
    else if ((kind === 'Update' || kind === 'Add') && line.startsWith('+'))
      after.push(line.slice(1));
    else if (kind === 'Update' && line.startsWith(' ')) {
      before.push(line.slice(1));
      after.push(line.slice(1));
    } else if (line !== '') targets.push(null);
  }
  flush();
  return { targets, edits };
}
