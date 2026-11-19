import assert from 'node:assert/strict';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { applyInstall, previewInstall } from '../../src/installation.js';

const PACKAGE_DIRECTORY = fileURLToPath(new URL('../../../', import.meta.url));

async function setupInstall(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'praxis-apply-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const homeDirectory = await realpath(directory);
  const marketplaceDirectory = join(
    homeDirectory,
    '.local',
    'share',
    'praxis',
    'codex',
    'marketplace',
  );
  const targetDirectory = join(marketplaceDirectory, 'plugins', 'praxis');
  const result = await previewInstall(
    { client: 'codex' },
    { targetDirectory, hostConfigPath: join(homeDirectory, '.codex', 'config.toml') },
    async () => ({ targetOwned: false, source: 'absent', limitations: [] }),
  );
  assert.ok(result.ok);
  assert.equal(result.value.deployment, 'create');
  return { homeDirectory, marketplaceDirectory, targetDirectory, preview: result.value };
}

test('preserves an unknown directory that appears after preview and makes no Codex calls', async (t) => {
  const { homeDirectory, targetDirectory, preview } = await setupInstall(t);
  await mkdir(targetDirectory, { recursive: true });
  const note = join(targetDirectory, 'notes.txt');
  await writeFile(note, 'keep me\n');
  const calls: string[][] = [];

  await assert.rejects(
    applyInstall(preview, {
      homeDirectory,
      packageDirectory: PACKAGE_DIRECTORY,
      runCodex: async (args) => {
        calls.push([...args]);
        return '{"marketplaces":[]}';
      },
    }),
    { code: 'TARGET_UNOWNED' },
  );
  assert.deepEqual(await readdir(targetDirectory), ['notes.txt']);
  assert.equal(await readFile(note, 'utf8'), 'keep me\n');
  assert.deepEqual(calls, []);
});

test('rejects a symlink in the install path before writing or calling Codex', async (t) => {
  const { homeDirectory, targetDirectory, preview } = await setupInstall(t);
  const external = join(homeDirectory, 'external');
  await mkdir(external);
  await writeFile(join(external, 'notes.txt'), 'keep me\n');
  await symlink(external, join(homeDirectory, '.local'), 'dir');
  const calls: string[][] = [];

  await assert.rejects(
    applyInstall(preview, {
      homeDirectory,
      packageDirectory: PACKAGE_DIRECTORY,
      runCodex: async (args) => {
        calls.push([...args]);
        return '{"marketplaces":[]}';
      },
    }),
    { code: 'INVALID_TARGET' },
  );
  assert.deepEqual(await readdir(external), ['notes.txt']);
  assert.equal(await readFile(join(external, 'notes.txt'), 'utf8'), 'keep me\n');
  assert.deepEqual(await readdir(homeDirectory), ['.local', 'external']);
  assert.equal(preview.targetDirectory, targetDirectory);
  assert.deepEqual(calls, []);
});

test('rejects a preview target outside the Codex install path', async (t) => {
  const { homeDirectory, preview } = await setupInstall(t);
  let hostCalled = false;

  await assert.rejects(
    applyInstall(
      { ...preview, targetDirectory: join(homeDirectory, 'project', 'plugins', 'praxis') },
      {
        homeDirectory,
        packageDirectory: PACKAGE_DIRECTORY,
        runCodex: async () => {
          hostCalled = true;
          return '{"marketplaces":[]}';
        },
      },
    ),
    { code: 'INVALID_TARGET' },
  );
  assert.deepEqual(await readdir(homeDirectory), []);
  assert.equal(hostCalled, false);
});

test('rechecks the marketplace before publishing and preserves an unrelated source', async (t) => {
  const { homeDirectory, preview } = await setupInstall(t);
  const calls: string[][] = [];

  await assert.rejects(
    applyInstall(preview, {
      homeDirectory,
      packageDirectory: PACKAGE_DIRECTORY,
      runCodex: async (args) => {
        calls.push([...args]);
        return JSON.stringify({
          marketplaces: [{ name: 'praxis-local', root: join(homeDirectory, 'unrelated') }],
        });
      },
    }),
    { code: 'SOURCE_CONFLICT' },
  );
  assert.deepEqual(calls, [['plugin', 'marketplace', 'list', '--json']]);
  assert.deepEqual(await readdir(homeDirectory), []);
});

test('does not publish when the marketplace changes during staging', async (t) => {
  const { homeDirectory, marketplaceDirectory, preview } = await setupInstall(t);
  const calls: string[][] = [];

  await assert.rejects(
    applyInstall(preview, {
      homeDirectory,
      packageDirectory: PACKAGE_DIRECTORY,
      runCodex: async (args) => {
        calls.push([...args]);
        assert.deepEqual(args, ['plugin', 'marketplace', 'list', '--json']);
        await assert.rejects(stat(marketplaceDirectory), { code: 'ENOENT' });
        if (calls.length === 1) {
          return '{"marketplaces":[]}';
        }
        return JSON.stringify({
          marketplaces: [{ name: 'praxis-local', root: join(homeDirectory, 'unrelated') }],
        });
      },
    }),
    { code: 'SOURCE_CONFLICT' },
  );
  assert.equal(calls.length, 2);
  assert.deepEqual(await readdir(homeDirectory), []);
});

test('rechecks the staging parent after inspecting the Codex marketplace', async (t) => {
  const { homeDirectory, marketplaceDirectory, preview } = await setupInstall(t);
  const stagingParent = dirname(marketplaceDirectory);
  const outside = join(homeDirectory, 'outside');
  await mkdir(stagingParent, { recursive: true });
  await mkdir(outside);
  const calls: string[][] = [];

  await assert.rejects(
    applyInstall(preview, {
      homeDirectory,
      packageDirectory: join(homeDirectory, 'missing-package'),
      runCodex: async (args) => {
        calls.push([...args]);
        await rm(stagingParent, { recursive: true });
        await symlink(outside, stagingParent, 'dir');
        return '{"marketplaces":[]}';
      },
    }),
    { code: 'INVALID_TARGET' },
  );
  assert.deepEqual(calls, [['plugin', 'marketplace', 'list', '--json']]);
  assert.deepEqual(await readdir(outside), []);
});

test('publishes a complete plugin and pending ownership record before host registration', async (t) => {
  const { homeDirectory, marketplaceDirectory, targetDirectory, preview } = await setupInstall(t);
  const project = join(homeDirectory, 'project');
  const otherClient = join(homeDirectory, '.claude');
  const config = join(homeDirectory, '.codex');
  for (const directory of [project, otherClient, config]) {
    await mkdir(directory);
    await writeFile(join(directory, 'keep.txt'), 'keep me\n');
  }
  const calls: string[][] = [];
  const packageInfo: unknown = JSON.parse(
    await readFile(join(PACKAGE_DIRECTORY, 'package.json'), 'utf8'),
  );
  assert.ok(typeof packageInfo === 'object' && packageInfo !== null && 'version' in packageInfo);
  const expectedRecord = {
    client: 'codex',
    version: packageInfo.version,
    targetDirectory,
    marketplaceName: 'praxis-local',
    status: 'pending',
  };
  const recordPath = join(targetDirectory, '.praxis-install.json');

  await applyInstall(preview, {
    homeDirectory,
    packageDirectory: PACKAGE_DIRECTORY,
    runCodex: async (args) => {
      calls.push([...args]);
      if (args[2] === 'list') {
        return '{"marketplaces":[]}';
      }
      assert.deepEqual(JSON.parse(await readFile(recordPath, 'utf8')), expectedRecord);
      assert.equal((await stat(join(targetDirectory, 'plugin.json'))).isFile(), true);
      assert.equal(
        (await stat(join(marketplaceDirectory, '.agents', 'plugins', 'marketplace.json'))).isFile(),
        true,
      );
      assert.deepEqual((await readdir(join(targetDirectory, 'skills'))).sort(), [
        'debug',
        'develop',
        'investigate',
        'review',
        'verify',
      ]);
      assert.deepEqual((await readdir(join(targetDirectory, 'references', 'workflows'))).sort(), [
        'README.md',
        'debug.md',
        'develop.md',
        'investigate.md',
        'review.md',
        'verify.md',
      ]);
      assert.equal((await readdir(join(targetDirectory, 'references', 'guidance'))).length, 15);
      assert.equal(
        (await stat(join(targetDirectory, 'references', 'guidance', 'README.md'))).isFile(),
        true,
      );
      return JSON.stringify({
        marketplaceName: 'praxis-local',
        installedRoot: marketplaceDirectory,
      });
    },
  });

  assert.deepEqual(calls, [
    ['plugin', 'marketplace', 'list', '--json'],
    ['plugin', 'marketplace', 'list', '--json'],
    ['plugin', 'marketplace', 'list', '--json'],
    ['plugin', 'marketplace', 'add', marketplaceDirectory, '--json'],
    ['plugin', 'add', 'praxis@praxis-local'],
  ]);
  assert.deepEqual(JSON.parse(await readFile(recordPath, 'utf8')), {
    ...expectedRecord,
    status: 'attached',
  });
  assert.deepEqual(await readdir(dirname(marketplaceDirectory)), ['marketplace']);
  for (const directory of [project, otherClient, config]) {
    assert.deepEqual(await readdir(directory), ['keep.txt']);
    assert.equal(await readFile(join(directory, 'keep.txt'), 'utf8'), 'keep me\n');
  }
});

for (const link of ['../../guidance/missing.md', '../../../outside.md']) {
  test(`refuses to publish a staged plugin with an invalid reference to ${link}`, async (t) => {
    const { homeDirectory, preview } = await setupInstall(t);
    const packageDirectory = await mkdtemp(join(homeDirectory, 'package-'));
    await cp(join(PACKAGE_DIRECTORY, 'content'), join(packageDirectory, 'content'), {
      recursive: true,
    });
    await cp(join(PACKAGE_DIRECTORY, 'package.json'), join(packageDirectory, 'package.json'));
    await writeFile(
      join(packageDirectory, 'content', 'skills', 'develop', 'SKILL.md'),
      `[Invalid reference](${link})\n`,
    );
    // 文件存在也不能让插件引用暂存目录中的其他内容。
    await writeFile(join(homeDirectory, 'outside.md'), 'keep me\n');
    const originalHome = (await readdir(homeDirectory)).sort();
    const calls: string[][] = [];

    await assert.rejects(
      applyInstall(preview, {
        homeDirectory,
        packageDirectory,
        runCodex: async (args) => {
          calls.push([...args]);
          return '{"marketplaces":[]}';
        },
      }),
      { code: 'INVALID_PLUGIN_REFERENCE' },
    );
    assert.deepEqual((await readdir(homeDirectory)).sort(), originalHome);
    assert.equal(await readFile(join(homeDirectory, 'outside.md'), 'utf8'), 'keep me\n');
    assert.deepEqual(calls, [['plugin', 'marketplace', 'list', '--json']]);
  });
}
