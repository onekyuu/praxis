import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  codexPluginFiles,
  generateCodexPlugin,
  resolveCodexMarketplaceDirectory,
} from '../../src/hosts/codex.js';
import { selectResources } from '../../src/installation.js';
import { assertDocumentLinks, localLinks } from './document-links.js';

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

for (const sameDocument of [true, false]) {
  test(`detects a renamed heading in a ${sameDocument ? 'same-document' : 'cross-document'} link`, async (t) => {
    const { directory } = await fixture(t);
    const source = join(directory, 'source.md');
    const target = sameDocument ? source : join(directory, 'target.md');
    const link = `[See section](${sameDocument ? '' : 'target.md'}#git-%E7%BA%A6%E5%AE%9A-1)`;
    const documents = sameDocument ? [source] : [source, target];
    if (!sameDocument) await writeFile(source, link);
    const intro = sameDocument ? link : '';
    await writeFile(target, `${intro}\n\n## Git 约定\n\n## Git 约定\n`);
    await assertDocumentLinks(documents);

    await writeFile(target, `${intro}\n\n## Git 约定\n\n## 新标题\n\n~~~md\n## Git 约定\n~~~\n`);
    await assert.rejects(assertDocumentLinks(documents), /git-%E7%BA%A6%E5%AE%9A-1/);
  });
}

test('generates a complete Codex plugin with links between skills and shared guidance', async (t) => {
  const { marketplaceDirectory, pluginDirectory, resources } = await fixture(t);

  await generateCodexPlugin(resources, marketplaceDirectory, packageDirectory);

  assert.ok(existsSync(pluginDirectory), '应生成 Codex 插件目录');
  const skills = ['source-guidance', 'source-review'];
  assert.deepEqual((await readdir(join(pluginDirectory, 'skills'))).sort(), skills);
  for (const entry of skills) {
    assert.deepEqual(await readdir(join(pluginDirectory, 'skills', entry)), ['SKILL.md']);
  }
  const guidanceDirectory = join(pluginDirectory, 'references', 'guidance');
  const guidance = [
    'README.md',
    'backend.md',
    'boundaries.md',
    'css.md',
    'database.md',
    'design.md',
    'frontend.md',
    'implementation.md',
    'modules.md',
    'python.md',
    'react.md',
    'rust.md',
    'testing.md',
    'typescript.md',
    'verification.md',
    'writing.md',
  ];
  assert.deepEqual((await readdir(guidanceDirectory)).sort(), guidance);

  assert.deepEqual(await readdir(join(pluginDirectory, 'references')), ['guidance']);
  for (const entry of skills) {
    const skill = await readFile(join(pluginDirectory, 'skills', entry, 'SKILL.md'), 'utf8');
    assert.ok(localLinks(skill).includes('../../references/guidance/README.md'), entry);
    assert.match(skill, new RegExp('^name: ' + entry + '$', 'm'));
    assert.match(skill, /^description: .+/m);
  }

  const documents = [
    ...skills.map((entry) => join(pluginDirectory, 'skills', entry, 'SKILL.md')),
    ...guidance.map((file) => join(guidanceDirectory, file)),
  ];
  assert.deepEqual(
    codexPluginFiles(resources).toSorted(),
    [
      '.codex-plugin/plugin.json',
      'assets/icon.png',
      ...(await readdir(join(pluginDirectory, 'hooks'))).map((name) => 'hooks/' + name),
      ...documents.map((file) => relative(pluginDirectory, file)),
    ].sort(),
  );

  await assertDocumentLinks(documents);
});

for (const link of ['missing.md', '../../../outside.md']) {
  test(`rejects a guidance reference to ${link} before writing the plugin`, async (t) => {
    const { directory, marketplaceDirectory, resources } = await fixture(t);
    const packageFixture = join(directory, 'package');
    await mkdir(packageFixture);
    await cp(join(packageDirectory, 'dist/hooks'), join(packageFixture, 'dist/hooks'), {
      recursive: true,
    });
    await cp(join(packageDirectory, 'content'), join(packageFixture, 'content'), {
      recursive: true,
    });
    await writeFile(join(packageFixture, 'package.json'), JSON.stringify({ version: '2.0.0' }));
    await writeFile(join(directory, 'outside.md'), '# Outside the package\n');
    await writeFile(
      join(packageFixture, 'content', 'guidance', 'verification.md'),
      `# Workflow\n\n[Broken reference](${link})\n`,
    );

    await assert.rejects(
      generateCodexPlugin(resources, marketplaceDirectory, packageFixture),
      (error: unknown) => {
        assert.ok(error instanceof Error && 'code' in error);
        assert.equal(error.code, 'INVALID_PLUGIN_REFERENCE');
        assert.ok(error.message.endsWith(`: ${link}`));
        return true;
      },
    );
    assert.equal(existsSync(marketplaceDirectory), false);
  });
}

test('writes an official Codex plugin manifest with the npm package version', async (t) => {
  const { directory, marketplaceDirectory, pluginDirectory, resources } = await fixture(t);
  const packageFixture = join(directory, 'package');
  await mkdir(packageFixture);
  await cp(join(packageDirectory, 'dist/hooks'), join(packageFixture, 'dist/hooks'), {
    recursive: true,
  });
  await cp(join(packageDirectory, 'content'), join(packageFixture, 'content'), { recursive: true });
  await writeFile(
    join(packageFixture, 'package.json'),
    JSON.stringify({ name: 'praxis', version: '2.5.7' }),
  );

  await generateCodexPlugin(resources, marketplaceDirectory, packageFixture);

  const manifestPath = join(pluginDirectory, '.codex-plugin/plugin.json');
  assert.ok(existsSync(manifestPath), '应生成 Codex 原生插件清单');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  assert.equal(manifest.hooks, './hooks/hooks.json');
  assert.equal(existsSync(join(pluginDirectory, 'plugin.json')), false);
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
    join(homedir(), '.local/share/praxis/codex/marketplace-local'),
  );
  assert.equal(
    resolveCodexMarketplaceDirectory(directory),
    join(directory, '.local/share/praxis/codex/marketplace-local'),
  );
  assert.deepEqual(await readdir(directory), []);
});
