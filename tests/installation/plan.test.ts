import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { type TestContext } from 'node:test';

import { previewInstall, previewLocalInstall, selectResources } from '../../src/installation.js';

const selection = { client: 'codex' } as const;
const originalConfig = Buffer.from('[plugins."existing@local"]\nenabled = true\n');

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'praxis-preview-'));
  t.after(() => rm(directory, { recursive: true, force: true }));

  const paths = {
    targetDirectory: join(directory, 'marketplace', 'plugins', 'praxis'),
    hostConfigPath: join(directory, 'config.toml'),
  };

  await writeFile(paths.hostConfigPath, originalConfig);

  return { directory, paths };
}

test('previews a Codex install without changing the target or host config', async (t) => {
  const { directory, paths } = await fixture(t);
  const result = await previewInstall(selection, paths, async () => ({
    targetOwned: false,
    source: 'absent',
    limitations: [],
  }));

  assert.deepEqual(await readdir(directory), ['config.toml']);
  assert.deepEqual(await readFile(paths.hostConfigPath), originalConfig);
  assert.ok(result.ok);
  assert.equal(result.value.client, 'codex');
  assert.equal(result.value.targetDirectory, paths.targetDirectory);
  const selected = selectResources(selection);
  assert.ok(selected.ok);
  assert.deepEqual(result.value.entries, selected.value.entries);
  assert.deepEqual(result.value.resources, selected.value.resources);
  assert.ok(result.value.resources.some(({ id }) => id === 'workflow:orchestration'));
  assert.equal(result.value.deployment, 'create');
  assert.deepEqual(result.value.hostActions, ['add-source', 'install-plugin']);
  assert.deepEqual(result.value.limitations, []);
  assert.deepEqual(result.value.conflicts, []);
  assert.equal(result.value.clearsLocalFiles, false);
});

test('reports a host compatibility limitation without writing', async (t) => {
  const { directory, paths } = await fixture(t);
  const result = await previewInstall(selection, paths, async () => ({
    targetOwned: false,
    source: 'absent',
    limitations: ['Codex CLI unavailable'],
  }));

  assert.ok(result.ok);
  assert.deepEqual(result.value.limitations, ['Codex CLI unavailable']);
  assert.equal(result.value.deployment, 'none');
  assert.deepEqual(result.value.hostActions, []);
  assert.deepEqual(await readdir(directory), ['config.toml']);
  assert.deepEqual(await readFile(paths.hostConfigPath), originalConfig);
});

for (const [operation, deployment, hostActions] of [
  ['install', 'replace', ['refresh-plugin']],
  ['remove', 'remove', ['uninstall-plugin', 'remove-source']],
] as const) {
  test(`reports local file loss for a planned ${deployment}`, async (t) => {
    const { paths } = await fixture(t);
    await mkdir(paths.targetDirectory, { recursive: true });
    const file = join(paths.targetDirectory, 'notes.txt');
    await writeFile(file, 'keep me');

    const result = await previewInstall(
      selection,
      paths,
      async () => ({
        targetOwned: true,
        source: 'owned',
        limitations: [],
      }),
      operation,
    );

    assert.ok(result.ok);
    assert.equal(result.value.deployment, deployment);
    assert.deepEqual(result.value.hostActions, hostActions);
    assert.equal(result.value.clearsLocalFiles, true);
    assert.deepEqual(await readdir(paths.targetDirectory), ['notes.txt']);
    assert.equal(await readFile(file, 'utf8'), 'keep me');
    assert.deepEqual(await readFile(paths.hostConfigPath), originalConfig);
  });
}

for (const [targetExists, source, conflict] of [
  [true, 'absent', 'TARGET_UNOWNED'],
  [false, 'foreign', 'SOURCE_CONFLICT'],
  [false, 'shared', 'SHARED_SOURCE'],
] as const) {
  test(`blocks a preview with ${conflict} without writing`, async (t) => {
    const { directory, paths } = await fixture(t);

    if (targetExists) {
      await mkdir(paths.targetDirectory, { recursive: true });
      await writeFile(join(paths.targetDirectory, 'notes.txt'), 'keep me');
    }

    const result = await previewInstall(selection, paths, async () => ({
      targetOwned: false,
      source,
      limitations: [],
    }));

    assert.ok(result.ok);
    assert.deepEqual(result.value.conflicts, [conflict]);
    assert.equal(result.value.deployment, 'none');
    assert.deepEqual(result.value.hostActions, []);
    assert.deepEqual(await readFile(paths.hostConfigPath), originalConfig);

    if (targetExists) {
      assert.deepEqual(await readdir(paths.targetDirectory), ['notes.txt']);
      assert.equal(await readFile(join(paths.targetDirectory, 'notes.txt'), 'utf8'), 'keep me');
    } else {
      assert.deepEqual(await readdir(directory), ['config.toml']);
    }
  });
}

test('previews the isolated Claude marketplace alongside an existing Codex directory', async (t) => {
  const { directory } = await fixture(t);
  const codex = join(directory, '.local/share/praxis/codex/marketplace-local');
  await mkdir(codex, { recursive: true });
  await writeFile(join(codex, 'sentinel'), 'keep');
  const options = {
    homeDirectory: directory,
    packageDirectory: fileURLToPath(new URL('../../../', import.meta.url)),
    runCodex: async () => assert.fail('called Codex'),
    runClaude: async (args: readonly string[]) =>
      args.includes('--help')
        ? `Usage: claude ${args.slice(0, -1).join(' ')} [options] <target>\n  --scope <scope>\n  --json`
        : '[]',
  };
  const preview = await previewLocalInstall({ client: 'claude-code' }, options);
  assert.ok(preview.ok);
  assert.equal(preview.value.deployment, 'create');
  assert.equal(
    preview.value.targetDirectory,
    join(
      await realpath(directory),
      '.local/share/praxis/claude-code/marketplace-local/plugins/praxis',
    ),
  );
  assert.equal(await readFile(join(codex, 'sentinel'), 'utf8'), 'keep');
});
