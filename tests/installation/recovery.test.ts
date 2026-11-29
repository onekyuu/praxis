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
import { applyInstall, getInstallStatus, previewLocalInstall } from '../../src/installation.js';

const PACKAGE_DIRECTORY = fileURLToPath(new URL('../../../', import.meta.url));

async function setupInstall(t: TestContext) {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'praxis-recovery-'));
  t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const homeDirectory = await realpath(temporaryDirectory);
  const root = resolveCodexMarketplaceDirectory(homeDirectory);
  const targetDirectory = resolveCodexPluginDirectory(root);
  const recordPath = join(targetDirectory, '.praxis-install.json');
  const marketplace = {
    name: 'praxis-local',
    root,
    marketplaceSource: { sourceType: 'local', source: root },
  };
  let registered = false;
  let installedVersion: string | undefined;
  const calls: string[][] = [];
  async function runCodex(args: readonly string[]): Promise<string> {
    calls.push([...args]);
    if (args.join(' ') === 'plugin marketplace add --help') {
      return 'Usage: codex plugin marketplace add <SOURCE>\n  --json\n';
    }
    if (args.join(' ') === 'plugin add --help') return 'Usage: codex plugin add <PLUGIN>\n';
    if (args[1] === 'marketplace' && args[2] === 'list') {
      return JSON.stringify({ marketplaces: registered ? [marketplace] : [] });
    }
    if (args[1] === 'marketplace' && args[2] === 'add') {
      registered = true;
      return JSON.stringify({ marketplaceName: marketplace.name, installedRoot: root });
    }
    if (args[1] === 'list') {
      return JSON.stringify({
        installed: installedVersion
          ? [
              {
                pluginId: 'praxis@praxis-local',
                installed: true,
                enabled: true,
                version: installedVersion,
                source: { source: 'local', path: targetDirectory },
              },
            ]
          : [],
      });
    }
    assert.deepEqual(args, ['plugin', 'add', 'praxis@praxis-local']);
    const manifest: unknown = JSON.parse(
      await readFile(join(targetDirectory, '.codex-plugin/plugin.json'), 'utf8'),
    );
    assert.ok(
      typeof manifest === 'object' &&
        manifest !== null &&
        'version' in manifest &&
        typeof manifest.version === 'string',
    );
    installedVersion = manifest.version;
    return '';
  }

  const options = { homeDirectory, packageDirectory: PACKAGE_DIRECTORY, runCodex };
  async function preview(installOptions = options) {
    const result = await previewLocalInstall({ client: 'codex' }, installOptions);
    assert.ok(result.ok);
    assert.deepEqual(result.value.conflicts, []);
    assert.deepEqual(result.value.limitations, []);
    calls.length = 0;
    return result.value;
  }
  return { root, targetDirectory, recordPath, preview, calls, options };
}

test('reports the published files and retry step when Codex registration fails', async (t) => {
  const { targetDirectory, recordPath, preview, options, calls } = await setupInstall(t);
  const failure = new Error('Registration failed');

  await assert.rejects(
    applyInstall(await preview(), {
      ...options,
      async runCodex(args) {
        if (args[1] === 'marketplace' && args[2] === 'add') {
          assert.ok(
            (await stat(join(targetDirectory, 'skills', 'source-guidance', 'SKILL.md'))).isFile(),
          );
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
      host: { state: 'unregistered' },
      nextAction: 'retry-install',
    },
  );

  const pending = await getInstallStatus(options);
  assert.equal(pending.publication, 'pending');
  assert.deepEqual(pending.host, { state: 'unregistered' });
  const before = await stat(targetDirectory);

  const retry = await preview();
  assert.equal(retry.maintenance, 'retry-attachment');
  await applyInstall(retry, options);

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
  const skill = join(targetDirectory, 'skills', 'source-guidance', 'SKILL.md');
  await writeFile(skill, '# Preserve my edits\n');
  const originalRecord = await readFile(recordPath, 'utf8');
  const packageDirectory = await mkdtemp(join(options.homeDirectory, 'candidate-'));
  await cp(join(PACKAGE_DIRECTORY, 'content'), join(packageDirectory, 'content'), {
    recursive: true,
  });
  await cp(join(PACKAGE_DIRECTORY, 'dist', 'hooks'), join(packageDirectory, 'dist', 'hooks'), {
    recursive: true,
  });
  await writeFile(join(packageDirectory, 'package.json'), '{"version":"2.0.0"}');
  const upgraded = { ...options, packageDirectory };
  const confirmed = await preview(upgraded);
  assert.equal(confirmed.maintenance, 'replace-version');
  await writeFile(
    join(packageDirectory, 'content', 'guidance', 'design.md'),
    '[Broken reference](../guidance/missing.md)',
  );

  await assert.rejects(applyInstall(confirmed, upgraded), {
    code: 'INVALID_PLUGIN_REFERENCE',
    step: 'generate',
    remaining: { deployment: 'previous', targetDirectory },
    nextAction: 'retry-install',
  });

  assert.equal(await readFile(skill, 'utf8'), '# Preserve my edits\n');
  assert.equal(await readFile(recordPath, 'utf8'), originalRecord);
  assert.deepEqual(calls, [['plugin', 'marketplace', 'list', '--json']]);
  assert.deepEqual(await readdir(dirname(root)), ['marketplace-local']);
});

test('reports the restored plugin when publishing the staged replacement fails', async (t) => {
  const { root, targetDirectory, recordPath, preview, options, calls } = await setupInstall(t);
  await applyInstall(await preview(), options);
  const guidanceFile = join(targetDirectory, 'references', 'guidance', 'design.md');
  await rm(guidanceFile);
  const original = await stat(targetDirectory);
  const originalRecord = await readFile(recordPath, 'utf8');
  const confirmed = await preview();
  assert.equal(confirmed.maintenance, 'repair-files');

  await assert.rejects(
    applyInstall(confirmed, {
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
  await assert.rejects(stat(guidanceFile), { code: 'ENOENT' });
  assert.deepEqual(
    calls,
    Array.from({ length: 2 }, () => ['plugin', 'marketplace', 'list', '--json']),
  );
  assert.deepEqual(await readdir(dirname(root)), ['marketplace-local']);
});

test('reports the old Codex version after a denied upgrade and retries only attachment', async (t) => {
  const { targetDirectory, recordPath, preview, options, calls } = await setupInstall(t);
  await applyInstall(await preview(), options);
  const previous = await getInstallStatus(options);
  assert.equal(previous.host.state, 'enabled');
  const packageDirectory = await mkdtemp(join(options.homeDirectory, 'upgrade-'));
  await cp(join(PACKAGE_DIRECTORY, 'content'), join(packageDirectory, 'content'), {
    recursive: true,
  });
  await cp(join(PACKAGE_DIRECTORY, 'dist', 'hooks'), join(packageDirectory, 'dist', 'hooks'), {
    recursive: true,
  });
  await writeFile(join(packageDirectory, 'package.json'), '{"version":"2.0.0"}');
  const upgraded = { ...options, packageDirectory };
  const confirmed = await preview(upgraded);
  assert.equal(confirmed.maintenance, 'replace-version');

  await assert.rejects(
    applyInstall(confirmed, {
      ...upgraded,
      async runCodex(args) {
        if (args[1] === 'add') {
          throw Object.assign(new Error('Refresh failed'), { stderr: 'Denied by policy' });
        }
        return options.runCodex(args);
      },
    }),
    {
      code: 'POLICY_DENIED',
      action: 'refresh-plugin',
      step: 'attach',
      remaining: { deployment: 'pending', targetDirectory },
      host: previous.host,
      nextAction: 'retry-install',
    },
  );
  const published = await getInstallStatus(upgraded);
  assert.equal(published.version, '2.0.0');
  assert.equal(published.publication, 'pending');
  assert.deepEqual(published.host, previous.host);
  const pending = await stat(targetDirectory);
  const guidanceFile = join(targetDirectory, 'references', 'guidance', 'verification.md');
  const generated = await stat(guidanceFile);
  const retry = await preview(upgraded);
  assert.partialDeepStrictEqual(retry, {
    maintenance: 'retry-attachment',
    deployment: 'none',
    clearsLocalFiles: false,
    hostActions: ['refresh-plugin'],
  });
  await applyInstall(retry, upgraded);

  assert.equal((await stat(targetDirectory)).ino, pending.ino);
  assert.equal((await stat(guidanceFile)).ino, generated.ino);
  assert.match(await readFile(recordPath, 'utf8'), /"status": "attached"/);
  assert.deepEqual(
    calls.filter((args) => args[2] !== 'list'),
    [['plugin', 'add', 'praxis@praxis-local']],
  );
  assert.deepEqual((await getInstallStatus(upgraded)).host, { state: 'enabled', version: '2.0.0' });
});
