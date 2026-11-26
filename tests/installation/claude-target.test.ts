import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { setupClaudeCodeCli } from '../cli/claude-code-fixture.js';
import { generateClaudeCodePlugin } from '../../src/hosts/claude-code.js';
import {
  applyInstall,
  previewLocalInstall,
  applyUninstall,
  getInstallStatus,
  previewUninstall,
  selectResources,
} from '../../src/installation.js';

async function fixture(t: TestContext) {
  const homeDirectory = await realpath(await mkdtemp(join(tmpdir(), 'praxis-claude-target-')));
  t.after(() => rm(homeDirectory, { recursive: true, force: true }));
  const client = 'claude-code' as const;
  const packageDirectory = fileURLToPath(new URL('../../../', import.meta.url));
  const root = join(homeDirectory, '.local/share/praxis/claude-code/marketplace-local');
  const targetDirectory = join(root, 'plugins/praxis');
  const selected = selectResources({ client });
  assert.ok(selected.ok);
  await mkdir(dirname(root), { recursive: true });
  const version = await generateClaudeCodePlugin(selected.value.resources, root, packageDirectory);
  const record = {
    client,
    version,
    targetDirectory,
    marketplaceName: 'praxis-local',
    status: 'pending',
  };
  const recordPath = join(targetDirectory, '.praxis-install.json');
  await writeFile(recordPath, JSON.stringify(record));
  return {
    client,
    homeDirectory,
    root,
    targetDirectory,
    record,
    recordPath,
    packageDirectory,
    runCodex: async () => assert.fail('called Codex'),
    runClaude: async () => '[]',
  };
}

test('Claude status checks its own manifest, README, license and ownership record', async (t) => {
  const options = await fixture(t);
  assert.equal((await getInstallStatus(options)).resources, 'complete');
  await rm(join(options.targetDirectory, 'LICENSE'));
  assert.equal((await getInstallStatus(options)).resources, 'incomplete');
  await writeFile(options.recordPath, JSON.stringify({ ...options.record, client: 'codex' }));
  assert.equal((await getInstallStatus(options)).conflict, 'TARGET_UNOWNED');
});

test('refuses to remove a Claude installation replaced after preview with a different owned directory', async (t) => {
  const options = await fixture(t);
  const preview = await previewUninstall(options);
  assert.ok(preview.ok);
  assert.equal(preview.value.deployment, 'remove');
  await rename(options.targetDirectory, options.targetDirectory + '.previous');
  await mkdir(options.targetDirectory);
  await writeFile(options.recordPath, JSON.stringify(options.record));
  await assert.rejects(applyUninstall(preview.value, options), { code: 'INSTALL_PREVIEW_CHANGED' });
  assert.equal(await readFile(options.recordPath, 'utf8'), JSON.stringify(options.record));
});

test('a rejected Claude install keeps a pending publication and retry attaches the same directory', async (t) => {
  const host = await setupClaudeCodeCli(t);
  const options = {
    client: 'claude-code' as const,
    homeDirectory: host.home,
    packageDirectory: fileURLToPath(new URL('../../../', import.meta.url)),
    runClaude: host.run,
    runCodex: async () => assert.fail('called Codex'),
  };
  await writeFile(host.config, JSON.stringify({ rejectPluginAdd: true }));
  const initial = await previewLocalInstall(options, options);
  assert.ok(initial.ok);
  await assert.rejects(applyInstall(initial.value, options), { code: 'POLICY_DENIED' });
  const pending = await getInstallStatus(options);
  assert.equal(pending.publication, 'pending');
  assert.equal(pending.host.state, 'registered');
  const state = JSON.parse(await readFile(host.config, 'utf8'));
  await writeFile(host.config, JSON.stringify({ ...state, rejectPluginAdd: false }));
  const retry = await previewLocalInstall(options, options);
  assert.ok(retry.ok);
  assert.equal(retry.value.maintenance, 'retry-attachment');
  await applyInstall(retry.value, options);
  const current = await previewLocalInstall(options, options);
  assert.ok(current.ok);
  assert.equal(current.value.maintenance, 'unchanged');
  assert.deepEqual(current.value.targetIdentity, retry.value.targetIdentity);
  const attached = await getInstallStatus(options);
  assert.equal(attached.publication, 'attached');
  assert.deepEqual(attached.host, { state: 'enabled', version: attached.version });
});

test('preserves a Claude source folder newly used by a project after user uninstall', async (t) => {
  const options = await fixture(t);
  const manifestPath = join(options.root, '.claude-plugin/marketplace.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.plugins.push({ name: 'other', source: './plugins/other' });
  await writeFile(manifestPath, JSON.stringify(manifest));
  const plugin = {
    id: 'praxis@praxis-local',
    scope: 'user',
    version: options.record.version,
    folderVersion: options.record.version,
    enabled: true,
    readFromFolder: options.targetDirectory,
  };
  let removed = false;
  const runClaude = async (args: readonly string[]) => {
    if (args[1] === 'marketplace')
      return JSON.stringify([{ name: 'praxis-local', source: 'directory', path: options.root }]);
    if (args[1] === 'list')
      return JSON.stringify(removed ? [{ ...plugin, scope: 'project' }] : [plugin]);
    assert.equal(args[1], 'uninstall');
    removed = true;
    return JSON.stringify({
      command: 'uninstall',
      outcome: 'ok',
      message: 'removed',
      pluginId: plugin.id,
      scope: 'user',
    });
  };
  const preview = await previewUninstall({ ...options, runClaude });
  assert.ok(preview.ok);
  assert.equal(preview.value.removesMarketplace, false);
  await assert.rejects(applyUninstall(preview.value, { ...options, runClaude }), {
    code: 'SOURCE_CONFLICT',
  });
  assert.equal(removed, true);
  assert.equal(await readFile(options.recordPath, 'utf8'), JSON.stringify(options.record));
});

test('reports an absent Claude plugin when its verified shared marketplace remains after removal', async (t) => {
  const options = await fixture(t);
  const manifestPath = join(options.root, '.claude-plugin/marketplace.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.plugins.push({ name: 'other', source: './plugins/other' });
  await writeFile(manifestPath, JSON.stringify(manifest));
  await rm(options.targetDirectory, { recursive: true });
  const status = await getInstallStatus({
    ...options,
    runClaude: async (args) =>
      args[1] === 'marketplace'
        ? JSON.stringify([{ name: 'praxis-local', source: 'directory', path: options.root }])
        : '[]',
  });
  assert.equal(status.conflict, undefined);
  assert.partialDeepStrictEqual(status, {
    resources: 'absent',
    publication: 'absent',
    version: null,
    sharedMarketplace: true,
    host: { state: 'registered' },
  });
});
