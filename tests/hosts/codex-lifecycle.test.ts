import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { applyCodexHostActions } from '../../src/hosts/codex.js';

test('registers the local marketplace and installs only praxis through Codex', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'praxis-codex-lifecycle-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const marketplaceDirectory = join(directory, 'marketplace with spaces');
  const configPath = join(directory, 'config.toml');
  const unrelatedConfig = '[plugins."other@personal"]\nenabled = true\n';
  await writeFile(configPath, unrelatedConfig);

  const calls: string[][] = [];
  await applyCodexHostActions(
    marketplaceDirectory,
    ['add-source', 'install-plugin'],
    async (args) => {
      calls.push([...args]);
      if (args[2] === 'list') {
        return JSON.stringify({ marketplaces: [{ name: 'personal', root: '/tmp/personal' }] });
      }
      if (args[2] === 'add') {
        return JSON.stringify({ marketplaceName: 'praxis-local', installedRoot: args[3] });
      }
      return '';
    },
  );

  assert.deepEqual(calls, [
    ['plugin', 'marketplace', 'list', '--json'],
    ['plugin', 'marketplace', 'add', marketplaceDirectory, '--json'],
    ['plugin', 'add', 'praxis@praxis-local'],
  ]);
  assert.deepEqual(await readdir(directory), ['config.toml']);
  assert.equal(await readFile(configPath, 'utf8'), unrelatedConfig);
});

test('rejects an existing marketplace with the same name and a different source', async () => {
  const calls: string[][] = [];

  await assert.rejects(
    applyCodexHostActions('/tmp/praxis-local', ['add-source', 'install-plugin'], async (args) => {
      calls.push([...args]);
      return JSON.stringify({
        marketplaces: [{ name: 'praxis-local', root: '/tmp/other' }],
      });
    }),
    { code: 'SOURCE_CONFLICT', action: 'list-sources' },
  );

  assert.deepEqual(calls, [['plugin', 'marketplace', 'list', '--json']]);
});

test('rejects an unreadable marketplace list before starting any writes', async () => {
  const calls: string[][] = [];

  await assert.rejects(
    applyCodexHostActions('/tmp/praxis-local', ['add-source', 'install-plugin'], async (args) => {
      calls.push([...args]);
      return JSON.stringify({ marketplaces: [null] });
    }),
    { code: 'INVALID_HOST_RESPONSE', action: 'list-sources' },
  );

  assert.deepEqual(calls, [['plugin', 'marketplace', 'list', '--json']]);
});

test('reports a missing Codex CLI before any follow-up action', async () => {
  const calls: string[][] = [];
  const missingCli = Object.assign(new Error('spawn codex ENOENT'), { code: 'ENOENT' });

  await assert.rejects(
    applyCodexHostActions('/tmp/praxis-local', ['add-source', 'install-plugin'], async (args) => {
      calls.push([...args]);
      throw missingCli;
    }),
    { code: 'CODEX_UNAVAILABLE', action: 'list-sources', cause: missingCli },
  );

  assert.deepEqual(calls, [['plugin', 'marketplace', 'list', '--json']]);
});

test('reports a Codex install-policy denial and stops without changing permissions', async () => {
  const calls: string[][] = [];
  const denied = Object.assign(new Error('Codex exited with status 1'), {
    code: 1,
    stderr: 'Error: plugin `praxis` is not available for install in marketplace `praxis-local`',
  });

  await assert.rejects(
    applyCodexHostActions('/tmp/praxis-local', ['add-source', 'install-plugin'], async (args) => {
      calls.push([...args]);
      if (args[2] === 'list') {
        return '{"marketplaces":[]}';
      }
      if (args[1] === 'add') {
        throw denied;
      }
      return JSON.stringify({ marketplaceName: 'praxis-local', installedRoot: args[3] });
    }),
    { code: 'POLICY_DENIED', action: 'install-plugin', cause: denied },
  );

  assert.deepEqual(calls, [
    ['plugin', 'marketplace', 'list', '--json'],
    ['plugin', 'marketplace', 'add', '/tmp/praxis-local', '--json'],
    ['plugin', 'add', 'praxis@praxis-local'],
  ]);
});

test('reports a failed registration and skips plugin installation', async () => {
  const calls: string[][] = [];
  const failure = Object.assign(new Error('Codex exited with status 2'), {
    code: 2,
    stderr: 'Error: invalid marketplace catalog',
  });

  await assert.rejects(
    applyCodexHostActions('/tmp/praxis-local', ['add-source', 'install-plugin'], async (args) => {
      calls.push([...args]);
      if (args[2] === 'list') {
        return '{"marketplaces":[]}';
      }
      throw failure;
    }),
    {
      code: 'CODEX_COMMAND_FAILED',
      action: 'add-source',
      cause: failure,
      message: 'Error: invalid marketplace catalog',
    },
  );

  assert.deepEqual(calls, [
    ['plugin', 'marketplace', 'list', '--json'],
    ['plugin', 'marketplace', 'add', '/tmp/praxis-local', '--json'],
  ]);
});

test('stops if Codex registers an unexpected marketplace name', async () => {
  const root = '/tmp/praxis-local';
  const calls: string[][] = [];

  await assert.rejects(
    applyCodexHostActions(root, ['add-source', 'install-plugin'], async (args) => {
      calls.push([...args]);
      if (args[2] === 'list') {
        return '{"marketplaces":[]}';
      }
      return JSON.stringify({ marketplaceName: 'other', installedRoot: root });
    }),
    { code: 'INVALID_HOST_RESPONSE', action: 'add-source' },
  );

  assert.deepEqual(calls, [
    ['plugin', 'marketplace', 'list', '--json'],
    ['plugin', 'marketplace', 'add', root, '--json'],
  ]);
});

test('refreshes the local plugin without registering its marketplace again', async () => {
  const root = '/tmp/praxis-local';
  const calls: string[][] = [];

  await applyCodexHostActions(root, ['add-source', 'refresh-plugin'], async (args) => {
    calls.push([...args]);
    return localMarketplaceList(root);
  });

  assert.deepEqual(calls, [
    ['plugin', 'marketplace', 'list', '--json'],
    ['plugin', 'add', 'praxis@praxis-local'],
  ]);
});

test('delegates plugin removal and optional source removal to Codex in order', async () => {
  const root = '/tmp/praxis-local';
  const calls: string[][] = [];

  await applyCodexHostActions(root, ['uninstall-plugin', 'remove-source'], async (args) => {
    calls.push([...args]);
    return localMarketplaceList(root);
  });

  assert.deepEqual(calls, [
    ['plugin', 'marketplace', 'list', '--json'],
    ['plugin', 'remove', 'praxis@praxis-local'],
    ['plugin', 'marketplace', 'remove', 'praxis-local'],
  ]);
});

test('recognizes the same marketplace when Codex reports its canonical path', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'praxis-codex-source-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = await realpath(directory);
  const alias = join(root, 'alias');
  await symlink(root, alias, 'dir');
  const calls: string[][] = [];

  await applyCodexHostActions(alias, ['refresh-plugin'], async (args) => {
    calls.push([...args]);
    return localMarketplaceList(root);
  });

  assert.deepEqual(calls, [
    ['plugin', 'marketplace', 'list', '--json'],
    ['plugin', 'add', 'praxis@praxis-local'],
  ]);
});

function localMarketplaceList(root: string): string {
  return JSON.stringify({
    marketplaces: [
      { name: 'praxis-local', root, marketplaceSource: { sourceType: 'local', source: root } },
    ],
  });
}
