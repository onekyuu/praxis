import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { packageRoot, plugin } from './source-plugin-fixture.js';
import { verifyEntry } from './guidance-coverage.js';
import { localLinks } from './document-links.js';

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
    '  保留缩进与 Markdown 换行。  ',
    '遵循目标文件适用的配置。\n\n~~~md\n### 这是范例中的标题\n~~~',
  ]) {
    await writeFile(
      join(source, 'content/guidance/writing.md'),
      '# 书写\n\n### W03\n\n' + body + '\n\n## 其他\n\n其他内容。\n',
    );
    const digest = createHash('sha256').update(body).digest('hex');
    for (const client of ['codex', 'claude-code'] as const) {
      const root = await plugin(t, client, source);
      await verifyEntry(
        root,
        client,
        'source-guidance',
        [{ source: 'W03', intent: '项目格式', task: '7.2', target: 'writing.md#w03' }],
        '1.2.3-dev',
      );
      const guidance = join(root, 'references/guidance');
      const topic = await readFile(join(guidance, 'writing.md'), 'utf8');
      assert.ok(topic.includes('### W03\n\n> 正文 SHA-256：`' + digest + '`\n\n' + body), client);
      assert.ok(
        (await readFile(join(guidance, 'README.md'), 'utf8')).includes('Praxis 包版本：1.2.3-dev'),
      );
    }
  }
});

test('an unnumbered section has a verifiable packaged body digest', async (t) => {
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

test('generated guidance selects defaults per decision and keeps consultation read-only', async (t) => {
  for (const client of ['codex', 'claude-code'] as const) {
    const root = await plugin(t, client);
    const read = (path: string) => readFile(join(root, path), 'utf8');
    const guidance = await read('skills/source-guidance/SKILL.md');
    const review = await read('skills/source-review/SKILL.md');
    const index = await read('references/guidance/README.md');
    const policy = await read('references/guidance/implementation.md');
    const topics = await readdir(join(root, 'references/guidance'));
    for (const path of [
      'skills/source-guidance/SKILL.md',
      'skills/source-review/SKILL.md',
      ...topics.map((file) => 'references/guidance/' + file),
    ]) {
      assert.doesNotMatch(
        await read(path),
        /PRAXIS_HOOK_CONTEXT|hooks\/record\.mjs|复制正文 SHA-256|补读登记/,
        client + '/' + path,
      );
    }
    assert.ok(localLinks(index).includes('react.md#c12'));
    assert.match(guidance, /只读/);
    assert.match(review, /临时文件/);
    assert.match(review, /最终差异/);
    assert.match(policy, /格式.*JSX/);
    const react = await read('references/guidance/react.md');
    const rule = react.split('\n### C12\n')[1].split('\n## ')[0];
    for (const decision of ['默认', '内联数组', '重复 JSX', '相反约定', '文案']) {
      assert.ok(rule.includes(decision), client + ' C12 ' + decision);
    }
  }
});
