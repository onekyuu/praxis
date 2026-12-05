import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { localLinks } from './document-links.js';
import { readDecisions, verifyEntry } from './guidance-coverage.js';
import { packageRoot, plugin } from './source-plugin-fixture.js';

const skills = ['source-guidance', 'source-review'];
const clients = ['codex', 'claude-code'] as const;
const coveragePath = join(packageRoot, 'docs/source-guidance-coverage.md');

test('both generated plugins expose every maintained engineering decision at the same version', async (t) => {
  const decisions = readDecisions(await readFile(coveragePath, 'utf8'));
  const topics = new Set(
    decisions.map((row) => row.source.match(/^(.*\.md):L\d+$/)?.[1]).filter(Boolean),
  );
  const { version } = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'));
  let first: Map<string, string> | undefined;
  for (const client of clients) {
    const root = await plugin(t, client);
    const manifest =
      client === 'codex' ? '.codex-plugin/plugin.json' : '.claude-plugin/plugin.json';
    assert.equal(JSON.parse(await readFile(join(root, manifest), 'utf8')).version, version);
    const index = await readFile(join(root, 'references/guidance/README.md'), 'utf8');
    assert.deepEqual(
      topics,
      new Set(localLinks(index).filter((url) => /^[a-z]+\.md$/.test(url))),
      client + ' 主题来源',
    );
    for (const skill of skills) {
      const current = await verifyEntry(root, client, skill, decisions, version);
      if (first) assert.deepEqual(current, first, client + '/' + skill);
      else first = current;
    }
  }
});

for (const client of clients) {
  test(
    client + ' identifies a missing index row, duplicate anchor and stale body digest',
    async (t) => {
      const root = await plugin(t, client);
      const guidance = join(root, 'references/guidance');
      const index = join(guidance, 'README.md'),
        topic = join(guidance, 'testing.md');
      const originalIndex = await readFile(index, 'utf8'),
        originalTopic = await readFile(topic, 'utf8');
      const rules = [
        { source: 'TD13', intent: '重试时序', task: '7.6', target: 'testing.md#td13' },
      ];
      const { version } = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'));
      async function reject(error: string) {
        for (const skill of skills)
          await assert.rejects(
            verifyEntry(root, client, skill, rules, version),
            new RegExp(client + '/' + skill + ' TD13.*' + error),
          );
      }
      await writeFile(
        index,
        originalIndex
          .split('\n')
          .filter((line) => !line.includes('(testing.md#td13)'))
          .join('\n'),
      );
      await reject('未列入索引');
      await writeFile(index, originalIndex);
      await writeFile(topic, originalTopic + '\n### TD13\n\n冲突正文\n');
      await reject('锚点数量');
      await writeFile(
        topic,
        originalTopic.replace(/(### TD13\n\n> 正文 SHA-256：`[a-f0-9]+`\n\n)/, '$1同版本改写。'),
      );
      await reject('正文摘要');
    },
  );
}
