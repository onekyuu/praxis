import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { localLinks } from './document-links.js';

export interface Decision {
  source: string;
  intent: string;
  task: string;
  target?: string;
}

export function readDecisions(markdown: string): Decision[] {
  return markdown
    .split('\n')
    .filter((line) => /^\|\s*`/.test(line))
    .map((line) => {
      const [, source, intent, task, destination] = line.split('|').map((cell) => cell.trim());
      const target = localLinks(destination)[0]?.replace(/^\.\.\/content\/guidance\//, '');
      assert.ok(target?.includes('#') || destination.startsWith('外部流程'), line);
      assert.match(task, /^7\.[2-6]$/);
      assert.ok(intent.length > 0, source);
      return { source: source.replaceAll('`', ''), intent, task, target };
    });
}

function sections(markdown: string) {
  const result = new Map<string, string[]>();
  const lines = markdown.replaceAll('\r\n', '\n').split('\n');
  let heading: string | undefined;
  let start = 0;
  let fence = '';
  function finish(end: number) {
    if (!heading) return;
    const bodies = result.get(heading) ?? [];
    const bodyLines = lines.slice(start, end);
    while (bodyLines.length && !bodyLines[0].trim()) bodyLines.shift();
    while (bodyLines.length && !bodyLines.at(-1)?.trim()) bodyLines.pop();
    bodies.push(bodyLines.join('\n'));
    result.set(heading, bodies);
  }
  for (const [i, line] of lines.entries()) {
    const delim = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (delim?.[1].startsWith(fence) && !delim[2].trim()) fence = '';
      continue;
    }
    if (delim) {
      fence = delim[1];
      continue;
    }
    const match = /^ {0,3}#{1,6}\s+(.+)$/.exec(line);
    if (match) {
      finish(i);
      heading = match[1]
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '')
        .replaceAll(' ', '-');
      start = i + 1;
    }
  }
  finish(lines.length);
  return result;
}

export async function verifyEntry(
  root: string,
  client: string,
  skill: string,
  decisions: Decision[],
  version: string,
) {
  const entry = join(root, 'skills', skill, 'SKILL.md');
  const context = client + '/' + skill;
  const reference = localLinks(await readFile(entry, 'utf8')).filter((link) =>
    link.endsWith('guidance/README.md'),
  );
  assert.equal(reference.length, 1, context + ' 共享索引');
  const indexPath = resolve(dirname(entry), reference[0]);
  const index = await readFile(indexPath, 'utf8');
  assert.equal(/^Praxis 包版本：(.+)$/m.exec(index)?.[1], version, context + ' 包版本');
  const links = new Set(localLinks(index));
  const files = new Map<string, ReturnType<typeof sections>>();
  const digests = new Map<string, string>();
  for (const { source, intent, target } of decisions) {
    if (!target) continue;
    const label = context + ' ' + source + ' ' + intent + ' ' + target;
    assert.ok(links.has(target), label + ' 未列入索引');
    const [file, anchor] = target.split('#');
    if (!files.has(file))
      files.set(file, sections(await readFile(join(dirname(indexPath), file), 'utf8')));
    const bodies = files.get(file)?.get(anchor) ?? [];
    assert.equal(bodies.length, 1, label + ' 正文锚点数量');
    const match = /^> 正文 SHA-256：`([a-f0-9]{64})`\n\n([\s\S]+)$/.exec(bodies[0]);
    assert.ok(match && match[2].trim(), label + ' 缺少摘要或正文');
    const digest = createHash('sha256').update(match[2], 'utf8').digest('hex');
    assert.equal(match[1], digest, label + ' 正文摘要');
    digests.set(target, digest);
  }
  return digests;
}
