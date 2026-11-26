import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { selectResources } from '../../src/catalog.js';
import { generateClaudeCodePlugin } from '../../src/hosts/claude-code.js';
import { assertDocumentLinks } from './document-links.js';

test('generates a self-contained native Claude Code plugin from the selected resources', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'praxis-claude-content-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const marketplaceRoot = join(directory, 'marketplace');
  const packageRoot = fileURLToPath(new URL('../../../', import.meta.url));
  const selected = selectResources({ client: 'claude-code' });
  assert.ok(selected.ok);
  await generateClaudeCodePlugin(selected.value.resources, marketplaceRoot, packageRoot);
  const marketplace = JSON.parse(
    await readFile(join(marketplaceRoot, '.claude-plugin/marketplace.json'), 'utf8'),
  );
  assert.equal(marketplace.name, 'praxis-local');
  assert.ok(marketplace.owner.name);
  assert.deepEqual(marketplace.plugins, [{ name: 'praxis', source: './plugins/praxis' }]);
  const plugin = resolve(marketplaceRoot, marketplace.plugins[0].source);
  const manifest = JSON.parse(await readFile(join(plugin, '.claude-plugin/plugin.json'), 'utf8'));
  assert.equal(manifest.name, 'praxis');
  assert.equal(
    manifest.version,
    JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8')).version,
  );
  const entries = [
    'debug',
    'develop',
    'investigate',
    'review',
    'setup-git',
    'setup-models',
    'setup-project',
    'verify',
  ];
  assert.deepEqual((await readdir(join(plugin, 'skills'))).sort(), entries);
  const documents = (await readdir(plugin, { recursive: true }))
    .filter((p) => p.endsWith('.md'))
    .map((p) => join(plugin, p));
  await assertDocumentLinks(documents);
  for (const entry of entries) {
    const skill = await readFile(join(plugin, 'skills', entry, 'SKILL.md'), 'utf8');
    assert.ok(skill.includes('name: ' + entry));
    assert.ok(skill.includes('../../references/workflows/' + entry + '.md'));
    assert.match(skill, /^description: .+/m);
  }
  const models = await readFile(join(plugin, 'skills/setup-models/SKILL.md'), 'utf8');
  assert.match(models, /explicitly/);
  assert.match(models, /\/praxis:setup-models/);
  for (const filename of documents) {
    const md = await readFile(filename, 'utf8');
    assert.doesNotMatch(
      md,
      /codex-models|--client (?:codex|<client>)|\.codex\/|CODEX_HOME|spawn_agent|wait_agent|model_reasoning_effort|当前 Codex 会话/i,
      filename,
    );
  }
  const setup = await readFile(join(plugin, 'references/workflows/setup-models.md'), 'utf8');
  for (const cmd of ['inspect', 'preview', 'apply'])
    assert.ok(setup.includes('praxis role-models ' + cmd + ' --client claude-code'));
  assert.ok(setup.includes('claude-code-models.md#新会话验证'));
});
