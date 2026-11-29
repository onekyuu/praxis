import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { selectResources } from '../../src/catalog.js';
import { generateClaudeCodePlugin } from '../../src/hosts/claude-code.js';
import { generateCodexPlugin } from '../../src/hosts/codex.js';
import { localLinks } from './document-links.js';

const packageRoot = fileURLToPath(new URL('../../../', import.meta.url));
const generators = { codex: generateCodexPlugin, 'claude-code': generateClaudeCodePlugin };

async function plugin(t: TestContext, client: keyof typeof generators, source = packageRoot) {
  const directory = await mkdtemp(join(tmpdir(), 'praxis-rules-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const marketplace = join(directory, 'marketplace');
  const selected = selectResources({ client });
  assert.ok(selected.ok);
  await generators[client](selected.value.resources, marketplace, source);
  return join(marketplace, 'plugins/praxis');
}

for (const client of ['codex', 'claude-code'] as const) {
  for (const [file, id] of [
    ['writing.md', 'W03'],
    ['modules.md', 'M05'],
    ['design.md', 'F08'],
  ]) {
    test(`${client} skills resolve ${id} through the shared index`, async (t) => {
      const root = await plugin(t, client);
      for (const skill of ['source-guidance', 'source-review']) {
        const entry = join(root, 'skills', skill, 'SKILL.md');
        const indexLink = localLinks(await readFile(entry, 'utf8')).find((link) =>
          link.endsWith('guidance/README.md'),
        );
        assert.ok(indexLink, skill);
        const index = resolve(dirname(entry), indexLink);
        const target = file + '#' + id.toLowerCase();
        assert.ok(localLinks(await readFile(index, 'utf8')).includes(target), target);
        const topic = await readFile(resolve(dirname(index), file), 'utf8');
        assert.match(topic, new RegExp('^### ' + id + '$', 'm'));
      }
    });
  }
}

for (const client of ['codex', 'claude-code'] as const) {
  test(`${client} exposes the installed package version for a rule selection`, async (t) => {
    const root = await plugin(t, client);
    const manifest =
      client === 'codex' ? '.codex-plugin/plugin.json' : '.claude-plugin/plugin.json';
    const { version } = JSON.parse(await readFile(join(root, manifest), 'utf8'));
    const index = await readFile(join(root, 'references/guidance/README.md'), 'utf8');
    assert.ok(index.includes('Praxis 包版本：' + version), version);
  });
}

test('same-version packages identify the exact W03 body handed to the writer', async (t) => {
  const source = await mkdtemp(join(tmpdir(), 'praxis-rule-text-'));
  t.after(() => rm(source, { recursive: true, force: true }));
  await cp(join(packageRoot, 'dist/hooks'), join(source, 'dist/hooks'), { recursive: true });
  await cp(join(packageRoot, 'content'), join(source, 'content'), { recursive: true });
  await cp(join(packageRoot, 'LICENSE'), join(source, 'LICENSE'));
  await writeFile(join(source, 'package.json'), '{"version":"1.2.3-dev"}');

  for (const body of [
    '遵循包内配置。',
    '遵循目标文件适用的配置。\n\n~~~md\n### 这是范例中的标题\n~~~',
  ]) {
    await writeFile(
      join(source, 'content/guidance/writing.md'),
      '# 书写\n\n### W03\n\n' + body + '\n\n## 其他\n\n其他内容。\n',
    );
    const digest = createHash('sha256').update(body).digest('hex');
    for (const client of ['codex', 'claude-code'] as const) {
      const root = await plugin(t, client, source);
      const guidance = join(root, 'references/guidance');
      const topic = await readFile(join(guidance, 'writing.md'), 'utf8');
      assert.ok(topic.includes('### W03\n\n> 正文 SHA-256：`' + digest + '`\n\n' + body), client);
      assert.ok(
        (await readFile(join(guidance, 'README.md'), 'utf8')).includes('Praxis 包版本：1.2.3-dev'),
      );
    }
  }
});

test('an unnumbered rule can be registered by its section and body digest', async (t) => {
  for (const client of ['codex', 'claude-code'] as const) {
    const root = await plugin(t, client);
    const path = join(root, 'references/guidance', 'design.md');
    const topic = await readFile(path, 'utf8');
    const section = topic.split('\n## 提取与保留\n')[1]?.split('\n## ')[0];
    assert.ok(section);
    const metadata = /^\n> 正文 SHA-256：`([a-f0-9]{64})`\n\n/.exec(section);
    assert.ok(metadata, 'design.md#提取与保留');
    const digest = createHash('sha256')
      .update(section.slice(metadata[0].length).trimEnd())
      .digest('hex');
    assert.equal(metadata[1], digest);
    assert.ok(
      localLinks(await readFile(join(dirname(path), 'README.md'), 'utf8')).includes(
        'design.md#提取与保留',
      ),
    );
  }
});
