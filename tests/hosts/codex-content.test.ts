import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { generateCodexPlugin, resolveCodexMarketplaceDirectory } from '../../src/hosts/codex.js';
import { selectResources } from '../../src/installation.js';

const packageDirectory = fileURLToPath(new URL('../../../', import.meta.url));

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'praxis-codex-content-'));
  t.after(() => rm(directory, { recursive: true, force: true }));

  const marketplaceDirectory = join(directory, 'marketplace');
  const pluginDirectory = join(marketplaceDirectory, 'plugins', 'praxis');
  const selected = selectResources({ client: 'codex' });
  assert.ok(selected.ok);

  return { directory, marketplaceDirectory, pluginDirectory, resources: selected.value.resources };
}

test('generates all Codex skills and one shared set of guidance with resolvable links', async (t) => {
  const { marketplaceDirectory, pluginDirectory, resources } = await fixture(t);

  await generateCodexPlugin(resources, marketplaceDirectory, packageDirectory);

  assert.ok(existsSync(pluginDirectory), '应生成 Codex 插件目录');
  const skills = ['debug', 'develop', 'review'];
  assert.deepEqual((await readdir(join(pluginDirectory, 'skills'))).sort(), skills);
  for (const entry of skills) {
    assert.deepEqual(await readdir(join(pluginDirectory, 'skills', entry)), ['SKILL.md']);
  }
  const guidanceDirectory = join(pluginDirectory, 'references', 'guidance');
  const guidance = [
    'README.md',
    'backend.md',
    'boundaries.md',
    'database.md',
    'design.md',
    'frontend.md',
    'implementation.md',
    'modules.md',
    'python.md',
    'react.md',
    'rust.md',
    'tdd.md',
    'typescript.md',
    'verification.md',
    'writing.md',
  ];
  assert.deepEqual((await readdir(guidanceDirectory)).sort(), guidance);

  const documents = [
    ...skills.map((entry) => join(pluginDirectory, 'skills', entry, 'SKILL.md')),
    ...guidance.map((file) => join(guidanceDirectory, file)),
  ];
  for (const document of documents) {
    const markdown = await readFile(document, 'utf8');
    const localLinks = [...markdown.matchAll(/\]\(([^)\s]+)\)/g)]
      .map(([, link]) => link)
      .filter((link) => !/^(?:https?:|#)/.test(link));

    if (document.endsWith('SKILL.md')) {
      assert.ok(localLinks.includes('../../references/guidance/README.md'));
    }

    for (const link of localLinks) {
      const target = resolve(dirname(document), link);
      const fromRoot = relative(pluginDirectory, target);
      assert.ok(fromRoot.startsWith('references/guidance/'), link);
      assert.ok((await stat(target)).isFile(), link);
    }
  }
});

test('writes an official Codex plugin manifest with the npm package version', async (t) => {
  const { directory, marketplaceDirectory, pluginDirectory, resources } = await fixture(t);
  const packageFixture = join(directory, 'package');
  await mkdir(packageFixture);
  await cp(join(packageDirectory, 'content'), join(packageFixture, 'content'), { recursive: true });
  await writeFile(
    join(packageFixture, 'package.json'),
    JSON.stringify({ name: 'praxis', version: '2.5.7' }),
  );

  await generateCodexPlugin(resources, marketplaceDirectory, packageFixture);

  const manifestPath = join(pluginDirectory, 'plugin.json');
  assert.ok(existsSync(manifestPath), '应生成插件根目录的 plugin.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  assert.equal(manifest.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
  assert.equal(manifest.name, 'praxis');
  assert.equal(manifest.version, '2.5.7');
  assert.ok(typeof manifest.description === 'string' && manifest.description.length > 0);
});

test('writes a marketplace entry pointing to the plugin within its root', async (t) => {
  const { marketplaceDirectory, pluginDirectory, resources } = await fixture(t);

  await generateCodexPlugin(resources, marketplaceDirectory, packageDirectory);

  const marketplacePath = join(marketplaceDirectory, '.agents', 'plugins', 'marketplace.json');
  assert.ok(existsSync(marketplacePath), '应生成本地 marketplace.json');
  const marketplace = JSON.parse(await readFile(marketplacePath, 'utf8'));
  assert.deepEqual(marketplace, {
    name: 'praxis-local',
    plugins: [
      {
        name: 'praxis',
        source: { source: 'local', path: './plugins/praxis' },
        policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
        category: 'Developer Tools',
      },
    ],
  });
  assert.equal(resolve(marketplaceDirectory, marketplace.plugins[0].source.path), pluginDirectory);
});

test('resolves a stable marketplace location without creating directories', async (t) => {
  const { directory } = await fixture(t);

  assert.equal(
    resolveCodexMarketplaceDirectory(),
    join(homedir(), '.local/share/praxis/codex/marketplace'),
  );
  assert.equal(
    resolveCodexMarketplaceDirectory(directory),
    join(directory, '.local/share/praxis/codex/marketplace'),
  );
  assert.deepEqual(await readdir(directory), []);
});
