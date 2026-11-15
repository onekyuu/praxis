import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  resolveCodexMarketplaceDirectory,
  resolveCodexPluginDirectory,
} from '../../src/hosts/codex.js';
import { applyInstall, getInstallStatus, previewInstall } from '../../src/installation.js';

const PACKAGE_DIRECTORY = fileURLToPath(new URL('../../../', import.meta.url));

async function setupInstall(t: TestContext) {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'praxis-recovery-'));
  t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const homeDirectory = await realpath(temporaryDirectory);
  const root = resolveCodexMarketplaceDirectory(homeDirectory);
  const targetDirectory = resolveCodexPluginDirectory(root);
  const paths = { targetDirectory, hostConfigPath: join(homeDirectory, '.codex', 'config.toml') };
  const recordPath = join(targetDirectory, '.praxis-install.json');
  const marketplace = {
    name: 'praxis-local',
    root,
    marketplaceSource: { sourceType: 'local', source: root },
  };
  let registered = false;
  async function preview(targetOwned = false) {
    const result = await previewInstall({ client: 'codex' }, paths, async () => ({
      targetOwned,
      source: registered ? 'owned' : 'absent',
      limitations: [],
    }));
    assert.ok(result.ok);
    return result.value;
  }

  const calls: string[][] = [];
  async function runCodex(args: readonly string[]): Promise<string> {
    calls.push([...args]);
    if (args[1] === 'marketplace' && args[2] === 'list') {
      return JSON.stringify({ marketplaces: registered ? [marketplace] : [] });
    }
    if (args[1] === 'marketplace' && args[2] === 'add') {
      registered = true;
      return JSON.stringify({ marketplaceName: marketplace.name, installedRoot: root });
    }
    assert.deepEqual(args, ['plugin', 'add', 'praxis@praxis-local']);
    return '';
  }

  return {
    root,
    targetDirectory,
    recordPath,
    preview,
    calls,
    options: { homeDirectory, packageDirectory: PACKAGE_DIRECTORY, runCodex },
  };
}

test('reports the published files and retry step when Codex registration fails', async (t) => {
  const { targetDirectory, recordPath, preview, options, calls } = await setupInstall(t);
  const failure = new Error('Registration failed');

  await assert.rejects(
    applyInstall(await preview(), {
      ...options,
      async runCodex(args) {
        if (args[1] === 'marketplace' && args[2] === 'add') {
          assert.ok((await stat(join(targetDirectory, 'skills', 'develop', 'SKILL.md'))).isFile());
          throw failure;
        }
        return options.runCodex(args);
      },
    }),
    {
      code: 'CODEX_COMMAND_FAILED',
      action: 'add-source',
      step: 'attach',
      remaining: { deployment: 'pending', targetDirectory },
      nextAction: 'retry-install',
    },
  );

  const pending = await getInstallStatus(options);
  assert.equal(pending.publication, 'pending');
  assert.deepEqual(pending.host, { state: 'unregistered' });
  const before = await stat(targetDirectory);

  calls.length = 0;
  await applyInstall(await preview(true), options);

  assert.equal((await stat(targetDirectory)).ino, before.ino);
  const record: unknown = JSON.parse(await readFile(recordPath, 'utf8'));
  assert.ok(typeof record === 'object' && record !== null && 'status' in record);
  assert.equal(record.status, 'attached');
  assert.deepEqual(
    calls.filter((args) => args[2] !== 'list'),
    [
      [
        'plugin',
        'marketplace',
        'add',
        resolveCodexMarketplaceDirectory(options.homeDirectory),
        '--json',
      ],
      ['plugin', 'add', 'praxis@praxis-local'],
    ],
  );
});

test('keeps the previous plugin when validation of the staged package fails', async (t) => {
  const { root, targetDirectory, recordPath, preview, options, calls } = await setupInstall(t);
  await applyInstall(await preview(), options);
  const skill = join(targetDirectory, 'skills', 'develop', 'SKILL.md');
  await writeFile(skill, '# Preserve my edits\n');
  const originalRecord = await readFile(recordPath, 'utf8');
  const invalidPackage = await mkdtemp(join(options.homeDirectory, 'invalid-package-'));
  await cp(join(PACKAGE_DIRECTORY, 'content'), join(invalidPackage, 'content'), {
    recursive: true,
  });
  await writeFile(join(invalidPackage, 'package.json'), '{"version":"2.0.0"}');
  await writeFile(
    join(invalidPackage, 'content', 'skills', 'develop', 'SKILL.md'),
    '[Broken reference](../../guidance/missing.md)',
  );
  calls.length = 0;

  await assert.rejects(
    applyInstall(await preview(true), { ...options, packageDirectory: invalidPackage }),
    {
      code: 'INVALID_PLUGIN_REFERENCE',
      step: 'generate',
      remaining: { deployment: 'previous', targetDirectory },
      nextAction: 'retry-install',
    },
  );

  assert.equal(await readFile(skill, 'utf8'), '# Preserve my edits\n');
  assert.equal(await readFile(recordPath, 'utf8'), originalRecord);
  assert.deepEqual(calls, [['plugin', 'marketplace', 'list', '--json']]);
  assert.deepEqual(await readdir(dirname(root)), ['marketplace']);
});

test('reports the restored plugin when publishing the staged replacement fails', async (t) => {
  const { root, targetDirectory, recordPath, preview, options, calls } = await setupInstall(t);
  await applyInstall(await preview(), options);
  const index = join(targetDirectory, 'references', 'guidance', 'README.md');
  await rm(index);
  const original = await stat(targetDirectory);
  const originalRecord = await readFile(recordPath, 'utf8');
  calls.length = 0;

  await assert.rejects(
    applyInstall(await preview(true), {
      ...options,
      async runCodex(args) {
        if (calls.length === 1) {
          const parent = dirname(root);
          const stage = (await readdir(parent)).find((entry) => entry.startsWith('.praxis-stage-'));
          assert.ok(stage);
          await rm(resolveCodexPluginDirectory(join(parent, stage, 'marketplace')), {
            recursive: true,
          });
        }
        return options.runCodex(args);
      },
    }),
    {
      code: 'ENOENT',
      step: 'publish',
      remaining: { deployment: 'previous', targetDirectory },
      nextAction: 'retry-install',
    },
  );

  assert.equal((await stat(targetDirectory)).ino, original.ino);
  assert.equal(await readFile(recordPath, 'utf8'), originalRecord);
  await assert.rejects(stat(index), { code: 'ENOENT' });
  assert.deepEqual(
    calls,
    Array.from({ length: 2 }, () => ['plugin', 'marketplace', 'list', '--json']),
  );
  assert.deepEqual(await readdir(dirname(root)), ['marketplace']);
});

test('retries a pending same-version refresh without accepting the old Codex registration', async (t) => {
  const { targetDirectory, preview, options, calls } = await setupInstall(t);
  await applyInstall(await preview(), options);
  await rm(join(targetDirectory, 'references', 'guidance', 'README.md'));

  await assert.rejects(
    applyInstall(await preview(true), {
      ...options,
      async runCodex(args) {
        if (args[1] === 'add') {
          throw new Error('Refresh failed');
        }
        return options.runCodex(args);
      },
    }),
    {
      code: 'CODEX_COMMAND_FAILED',
      action: 'refresh-plugin',
      step: 'attach',
      remaining: { deployment: 'pending', targetDirectory },
      nextAction: 'retry-install',
    },
  );
  const pending = await stat(targetDirectory);
  assert.ok((await stat(join(targetDirectory, 'references', 'guidance', 'README.md'))).isFile());
  calls.length = 0;

  await applyInstall(await preview(true), options);

  assert.equal((await stat(targetDirectory)).ino, pending.ino);
  assert.deepEqual(
    calls.filter((args) => args[2] !== 'list'),
    [['plugin', 'add', 'praxis@praxis-local']],
  );
});
