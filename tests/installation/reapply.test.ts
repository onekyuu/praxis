import assert from 'node:assert/strict';
import {
  cp,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  resolveCodexMarketplaceDirectory,
  resolveCodexMarketplaceManifest,
  resolveCodexPluginDirectory,
} from '../../src/hosts/codex.js';
import { applyInstall, previewInstall } from '../../src/installation.js';

const PACKAGE_DIRECTORY = fileURLToPath(new URL('../../../', import.meta.url));
const LIST_MARKETPLACES = ['plugin', 'marketplace', 'list', '--json'];
const LIST_PLUGINS = ['plugin', 'list', '--marketplace', 'praxis-local', '--json'];

async function installFixture(t: TestContext) {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'praxis-reapply-'));
  t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const homeDirectory = await realpath(temporaryDirectory);
  const root = resolveCodexMarketplaceDirectory(homeDirectory);
  const targetDirectory = resolveCodexPluginDirectory(root);
  const paths = { targetDirectory, hostConfigPath: join(homeDirectory, '.codex', 'config.toml') };
  const calls: string[][] = [];
  const marketplaceSource = { sourceType: 'local', source: root };
  let registered = false;
  let installedVersion: unknown;

  async function runCodex(args: readonly string[]): Promise<string> {
    calls.push([...args]);
    if (args[1] === 'marketplace' && args[2] === 'list') {
      return JSON.stringify({
        marketplaces: registered ? [{ name: 'praxis-local', root, marketplaceSource }] : [],
      });
    }
    if (args[1] === 'marketplace' && args[2] === 'add') {
      registered = true;
      return JSON.stringify({ marketplaceName: 'praxis-local', installedRoot: root });
    }
    if (args[1] === 'add') {
      assert.deepEqual(args, ['plugin', 'add', 'praxis@praxis-local']);
      const manifest: unknown = JSON.parse(
        await readFile(join(targetDirectory, 'plugin.json'), 'utf8'),
      );
      assert.ok(typeof manifest === 'object' && manifest !== null && 'version' in manifest);
      installedVersion = manifest.version;
      return '';
    }
    assert.deepEqual(args, LIST_PLUGINS);
    return JSON.stringify({
      installed: [
        {
          pluginId: 'praxis@praxis-local',
          version: installedVersion,
          installed: true,
          enabled: true,
          source: { source: 'local', path: targetDirectory },
          marketplaceSource,
        },
      ],
      available: [],
    });
  }

  async function preview() {
    const result = await previewInstall({ client: 'codex' }, paths, async () => ({
      targetOwned: registered,
      source: registered ? 'owned' : 'absent',
      limitations: [],
    }));
    assert.ok(result.ok);
    return result.value;
  }

  const options = { homeDirectory, packageDirectory: PACKAGE_DIRECTORY, runCodex };
  await applyInstall(await preview(), options);
  calls.length = 0;
  return { calls, options, preview, root, targetDirectory };
}

test('leaves an attached and complete same-version installation untouched', async (t) => {
  const { calls, options, preview, root, targetDirectory } = await installFixture(t);
  const skill = join(targetDirectory, 'skills', 'develop', 'SKILL.md');
  const extra = join(targetDirectory, 'notes.txt');
  await writeFile(skill, '# Local edits\n');
  await writeFile(extra, 'keep me\n');
  const trackedPaths = [
    root,
    targetDirectory,
    join(targetDirectory, '.praxis-install.json'),
    skill,
    extra,
  ];
  const timestamp = new Date('2020-01-01T00:00:00Z');
  for (const path of trackedPaths) {
    await utimes(path, timestamp, timestamp);
  }
  const before = await Promise.all(trackedPaths.map((path) => stat(path)));

  await applyInstall(await preview(), options);

  const after = await Promise.all(trackedPaths.map((path) => stat(path)));
  assert.deepEqual(
    after.map(({ ino, mtimeMs }) => ({ ino, mtimeMs })),
    before.map(({ ino, mtimeMs }) => ({ ino, mtimeMs })),
  );
  assert.equal(await readFile(skill, 'utf8'), '# Local edits\n');
  assert.equal(await readFile(extra, 'utf8'), 'keep me\n');
  assert.deepEqual(calls, [LIST_MARKETPLACES, LIST_PLUGINS]);
});

async function assertCompleteResources(targetDirectory: string, packageDirectory: string) {
  const entries = ['debug', 'develop', 'investigate', 'review', 'verify'];
  assert.deepEqual((await readdir(join(targetDirectory, 'skills'))).sort(), entries);
  for (const entry of entries) {
    const source = await readFile(
      join(packageDirectory, 'content', 'skills', entry, 'SKILL.md'),
      'utf8',
    );
    assert.equal(
      await readFile(join(targetDirectory, 'skills', entry, 'SKILL.md'), 'utf8'),
      source
        .replaceAll('](../../guidance/', '](../../references/guidance/')
        .replaceAll('](../../workflows/', '](../../references/workflows/'),
    );
  }
  assert.deepEqual((await readdir(join(targetDirectory, 'references', 'workflows'))).sort(), [
    'README.md',
    'debug.md',
    'develop.md',
    'investigate.md',
    'review.md',
    'verify.md',
  ]);
  const sourceDirectory = join(packageDirectory, 'content', 'guidance');
  const guidanceDirectory = join(targetDirectory, 'references', 'guidance');
  const guidanceFiles = (await readdir(sourceDirectory)).sort();
  assert.equal(guidanceFiles.length, 15);
  assert.deepEqual((await readdir(guidanceDirectory)).sort(), guidanceFiles);
  for (const file of guidanceFiles) {
    assert.equal(
      await readFile(join(guidanceDirectory, file), 'utf8'),
      await readFile(join(sourceDirectory, file), 'utf8'),
    );
  }
}

test('replaces the entire owned plugin and refreshes Codex when the package version changes', async (t) => {
  const { calls, options, preview, root, targetDirectory } = await installFixture(t);
  const upgradedPackage = await mkdtemp(join(options.homeDirectory, 'upgrade-'));
  await cp(join(PACKAGE_DIRECTORY, 'content'), join(upgradedPackage, 'content'), {
    recursive: true,
  });
  const updatedSkill = join(upgradedPackage, 'content', 'skills', 'develop', 'SKILL.md');
  const originalSkill = await readFile(updatedSkill, 'utf8');
  await writeFile(updatedSkill, originalSkill + '\nNew package version.\n');
  const version = '2.0.0';
  await writeFile(join(upgradedPackage, 'package.json'), JSON.stringify({ version }));
  const localSkill = join(targetDirectory, 'skills', 'develop', 'SKILL.md');
  const extra = join(targetDirectory, 'notes.txt');
  const outside = join(root, 'notes.txt');
  await writeFile(localSkill, '# Local edits\n');
  await writeFile(extra, 'discard me\n');
  await writeFile(outside, 'keep me\n');

  await applyInstall(await preview(), { ...options, packageDirectory: upgradedPackage });

  await assertCompleteResources(targetDirectory, upgradedPackage);
  assert.deepEqual(
    JSON.parse(await readFile(join(targetDirectory, '.praxis-install.json'), 'utf8')),
    {
      client: 'codex',
      version,
      targetDirectory,
      marketplaceName: 'praxis-local',
      status: 'attached',
    },
  );
  await assert.rejects(stat(extra), { code: 'ENOENT' });
  assert.equal(await readFile(outside, 'utf8'), 'keep me\n');
  assert.deepEqual(
    calls.filter((args) => args[1] !== 'marketplace' || args[2] !== 'list'),
    [['plugin', 'add', 'praxis@praxis-local']],
  );
});

test('rebuilds the same version and refreshes Codex when an expected file is missing', async (t) => {
  const { calls, options, preview, root, targetDirectory } = await installFixture(t);
  const index = join(targetDirectory, 'references', 'guidance', 'README.md');
  const skill = join(targetDirectory, 'skills', 'review', 'SKILL.md');
  const extra = join(targetDirectory, 'extra.md');
  const outside = join(root, 'keep.txt');
  const recordPath = join(targetDirectory, '.praxis-install.json');
  const originalRecord = await readFile(recordPath, 'utf8');
  await rm(index);
  await writeFile(skill, '# Local edits\n');
  await writeFile(extra, 'discard me\n');
  await writeFile(outside, 'keep me\n');

  await applyInstall(await preview(), options);

  await assertCompleteResources(targetDirectory, PACKAGE_DIRECTORY);
  assert.equal(await readFile(recordPath, 'utf8'), originalRecord);
  await assert.rejects(stat(extra), { code: 'ENOENT' });
  assert.equal(await readFile(outside, 'utf8'), 'keep me\n');
  assert.deepEqual(
    calls.filter((args) => args[1] !== 'marketplace' || args[2] !== 'list'),
    [['plugin', 'add', 'praxis@praxis-local']],
  );
});

test('retains local files when a complete installation only needs Codex to refresh', async (t) => {
  const { calls, options, preview, targetDirectory } = await installFixture(t);
  const note = join(targetDirectory, 'notes.txt');
  await writeFile(note, 'keep me\n');
  const previous = await stat(targetDirectory);

  await applyInstall(await preview(), {
    ...options,
    async runCodex(args) {
      if (args[1] === 'list') {
        calls.push([...args]);
        return '{"installed":[]}';
      }
      return options.runCodex(args);
    },
  });

  assert.equal((await stat(targetDirectory)).ino, previous.ino);
  assert.equal(await readFile(note, 'utf8'), 'keep me\n');
  assert.deepEqual(calls, [
    LIST_MARKETPLACES,
    LIST_PLUGINS,
    LIST_MARKETPLACES,
    ['plugin', 'add', 'praxis@praxis-local'],
  ]);
});

test('rejects replacement when the local marketplace has a second plugin', async (t) => {
  const { calls, options, preview, root, targetDirectory } = await installFixture(t);
  const otherPlugin = join(root, 'plugins', 'other');
  await cp(targetDirectory, otherPlugin, { recursive: true });
  const note = join(targetDirectory, 'notes.txt');
  const otherNote = join(otherPlugin, 'notes.txt');
  await writeFile(note, 'keep Praxis\n');
  await writeFile(otherNote, 'keep other plugin\n');
  const manifest = resolveCodexMarketplaceManifest(root);
  const sharedCatalog = JSON.stringify({
    name: 'praxis-local',
    plugins: [
      { name: 'praxis', source: { source: 'local', path: './plugins/praxis' } },
      { name: 'other', source: { source: 'local', path: './plugins/other' } },
    ],
  });
  const confirmedPreview = await preview();
  await writeFile(manifest, sharedCatalog);

  await assert.rejects(applyInstall(confirmedPreview, options), { code: 'SOURCE_CONFLICT' });

  assert.equal(await readFile(manifest, 'utf8'), sharedCatalog);
  assert.equal(await readFile(note, 'utf8'), 'keep Praxis\n');
  assert.equal(await readFile(otherNote, 'utf8'), 'keep other plugin\n');
  assert.deepEqual(calls, []);
});

test('preserves the plugin when its ownership record changes during staging', async (t) => {
  const { calls, options, preview, root, targetDirectory } = await installFixture(t);
  const index = join(targetDirectory, 'references', 'guidance', 'README.md');
  const record = join(targetDirectory, '.praxis-install.json');
  const confirmedPreview = await preview();
  await rm(index);

  await assert.rejects(
    applyInstall(confirmedPreview, {
      ...options,
      async runCodex(args) {
        if (calls.length === 1) {
          await writeFile(record, '{"client":"different"}\n');
        }
        return options.runCodex(args);
      },
    }),
    { code: 'TARGET_UNOWNED' },
  );

  assert.deepEqual(calls, [LIST_MARKETPLACES, LIST_MARKETPLACES]);
  await assert.rejects(stat(index), { code: 'ENOENT' });
  assert.equal(await readFile(record, 'utf8'), '{"client":"different"}\n');
  assert.deepEqual(await readdir(join(root, '..')), ['marketplace']);
});
