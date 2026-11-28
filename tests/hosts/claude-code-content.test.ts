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
  const entries = ['source-guidance', 'source-review'];
  assert.deepEqual((await readdir(join(plugin, 'skills'))).sort(), entries);
  const documents = (await readdir(plugin, { recursive: true }))
    .filter((p) => p.endsWith('.md'))
    .map((p) => join(plugin, p));
  await assertDocumentLinks(documents);
  for (const entry of entries) {
    const skill = await readFile(join(plugin, 'skills', entry, 'SKILL.md'), 'utf8');
    assert.ok(skill.includes('name: ' + entry));
    assert.ok(skill.includes('../../references/guidance/README.md'));
    assert.match(skill, /^description: .+/m);
  }
  assert.deepEqual(await readdir(join(plugin, 'references')), ['guidance']);
  const readme = await readFile(join(plugin, 'README.md'), 'utf8');
  for (const entry of entries) assert.ok(readme.includes('/praxis:' + entry));
});
