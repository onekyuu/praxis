import assert from 'node:assert/strict';
import {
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
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  resolveCodexMarketplaceDirectory,
  resolveCodexPluginDirectory,
} from '../../src/hosts/codex.js';
import { applyInstall, getInstallStatus, previewInstall } from '../../src/installation.js';

const PACKAGE_DIRECTORY = fileURLToPath(new URL('../../../', import.meta.url));
const LIST_MARKETPLACES = ['plugin', 'marketplace', 'list', '--json'];
const LIST_PLUGINS = ['plugin', 'list', '--marketplace', 'praxis-local', '--json'];

async function setupStatus(t: TestContext) {
  const temporary = await mkdtemp(join(tmpdir(), 'praxis-status-'));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const homeDirectory = await realpath(temporary);
  const root = resolveCodexMarketplaceDirectory(homeDirectory);
  const targetDirectory = resolveCodexPluginDirectory(root);
  const hostConfigPath = join(homeDirectory, '.codex', 'config.toml');
  const recordPath = join(targetDirectory, '.praxis-install.json');
  await mkdir(join(homeDirectory, '.codex'));
  await writeFile(hostConfigPath, '# Keep user configuration\n');
  const result = await previewInstall(
    { client: 'codex' },
    { targetDirectory, hostConfigPath },
    async () => ({ targetOwned: false, source: 'absent', limitations: [] }),
  );
  assert.ok(result.ok);

  return {
    homeDirectory,
    root,
    targetDirectory,
    hostConfigPath,
    recordPath,
    preview: result.value,
  };
}

async function installFixture(t: TestContext) {
  const fixture = await setupStatus(t);
  await applyInstall(fixture.preview, {
    homeDirectory: fixture.homeDirectory,
    packageDirectory: PACKAGE_DIRECTORY,
    async runCodex(args) {
      if (args[2] === 'list') {
        return '{"marketplaces":[]}';
      }
      if (args[2] === 'add') {
        return JSON.stringify({ marketplaceName: 'praxis-local', installedRoot: fixture.root });
      }
      assert.deepEqual(args, ['plugin', 'add', 'praxis@praxis-local']);
      return '';
    },
  });
  const record: unknown = JSON.parse(await readFile(fixture.recordPath, 'utf8'));
  assert.ok(typeof record === 'object' && record !== null && 'version' in record);
  assert.equal(typeof record.version, 'string');
  const marketplaceSource = { sourceType: 'local', source: fixture.root };
  const marketplaces = [{ name: 'praxis-local', root: fixture.root, marketplaceSource }];
  const plugin = {
    pluginId: 'praxis@praxis-local',
    version: record.version,
    installed: true,
    enabled: true,
    source: { source: 'local', path: fixture.targetDirectory },
    marketplaceSource,
  };
  return { ...fixture, marketplaces, plugin };
}

test('reports the candidate version and upgrade action when an older plugin is installed', async (t) => {
  const { homeDirectory, targetDirectory, recordPath, marketplaces, plugin } =
    await installFixture(t);
  await rm(join(targetDirectory, 'references', 'guidance'), { recursive: true });
  const packageDirectory = await mkdtemp(join(homeDirectory, 'newer-package-'));
  await writeFile(join(packageDirectory, 'package.json'), '{"version":"2.0.0"}');
  const localRecord = await readFile(recordPath);
  const options = {
    homeDirectory,
    packageDirectory,
    async runCodex(args: readonly string[]) {
      if (args[1] === 'marketplace') return JSON.stringify({ marketplaces });
      assert.deepEqual(args, LIST_PLUGINS);
      return JSON.stringify({ installed: [plugin] });
    },
  };
  const status = await getInstallStatus(options);

  assert.partialDeepStrictEqual(status, {
    candidateVersion: '2.0.0',
    version: plugin.version,
    resources: 'incomplete',
    publication: 'attached',
    nextAction: 'upgrade',
    taskVerification: 'unverified',
  });
  assert.deepEqual(status.host, { state: 'enabled', version: plugin.version });
  assert.deepEqual(await readFile(recordPath), localRecord);
});

test('reports complete resources awaiting attachment when marketplace registration failed', async (t) => {
  const { homeDirectory, hostConfigPath, preview, recordPath } = await setupStatus(t);
  await assert.rejects(
    applyInstall(preview, {
      homeDirectory,
      packageDirectory: PACKAGE_DIRECTORY,
      async runCodex(args) {
        if (args[2] === 'list') {
          return '{"marketplaces":[]}';
        }
        assert.equal(args[2], 'add');
        throw new Error('Registration failed');
      },
    }),
    { action: 'add-source', code: 'CODEX_COMMAND_FAILED' },
  );
  const before = await stat(recordPath);
  const originalRecord = await readFile(recordPath, 'utf8');
  const calls: string[][] = [];

  const result = await getInstallStatus({
    homeDirectory,
    async runCodex(args) {
      calls.push([...args]);
      return '{"marketplaces":[]}';
    },
  });

  assert.equal(result.resources, 'complete');
  assert.equal(result.publication, 'pending');
  assert.deepEqual(result.host, { state: 'unregistered' });
  assert.equal(result.taskVerification, 'unverified');
  assert.equal(result.nextAction, 'retry-attachment');
  assert.deepEqual(calls, [LIST_MARKETPLACES]);
  const after = await stat(recordPath);
  assert.equal(after.ino, before.ino);
  assert.equal(after.mtimeMs, before.mtimeMs);
  assert.equal(await readFile(recordPath, 'utf8'), originalRecord);
  assert.equal(await readFile(hostConfigPath, 'utf8'), '# Keep user configuration\n');
});

test('reports a registered marketplace separately from a disabled plugin', async (t) => {
  const { homeDirectory, marketplaces, plugin } = await installFixture(t);
  const calls: string[][] = [];
  const result = await getInstallStatus({
    homeDirectory,
    async runCodex(args) {
      calls.push([...args]);
      if (args[1] === 'marketplace') {
        return JSON.stringify({ marketplaces });
      }
      return JSON.stringify({ installed: [{ ...plugin, enabled: false }] });
    },
  });

  assert.deepEqual(result.host, { state: 'disabled', version: plugin.version });
  assert.equal(result.version, plugin.version);
  assert.equal(result.nextAction, 'enable-plugin');
  assert.deepEqual(calls, [LIST_MARKETPLACES, LIST_PLUGINS]);
});

test('asks for a new or reloaded session when Codex enables the current publication', async (t) => {
  const { homeDirectory, marketplaces, plugin } = await installFixture(t);
  const result = await getInstallStatus({
    homeDirectory,
    async runCodex(args) {
      if (args[1] === 'marketplace') {
        return JSON.stringify({ marketplaces });
      }
      assert.deepEqual(args, LIST_PLUGINS);
      return JSON.stringify({ installed: [plugin] });
    },
  });

  assert.deepEqual(result.host, { state: 'enabled', version: plugin.version });
  assert.equal(result.candidateVersion, plugin.version);
  assert.equal(result.publication, 'attached');
  assert.equal(result.nextAction, 'reload-or-start-new-session');
  assert.equal(result.taskVerification, 'unverified');
});

test('keeps a same-version publication pending when the refresh failed', async (t) => {
  const { homeDirectory, root, targetDirectory, hostConfigPath, marketplaces, plugin } =
    await installFixture(t);
  await rm(join(targetDirectory, 'references', 'guidance', 'verification.md'));
  const preview = await previewInstall(
    { client: 'codex' },
    { targetDirectory, hostConfigPath },
    async () => ({ targetOwned: true, source: 'owned', limitations: [] }),
  );
  assert.ok(preview.ok);
  await assert.rejects(
    applyInstall(preview.value, {
      homeDirectory,
      packageDirectory: PACKAGE_DIRECTORY,
      async runCodex(args) {
        if (args[1] === 'marketplace') {
          return JSON.stringify({ marketplaces });
        }
        assert.deepEqual(args, ['plugin', 'add', 'praxis@praxis-local']);
        throw new Error(`Refresh failed for ${root}`);
      },
    }),
    { action: 'refresh-plugin', code: 'CODEX_COMMAND_FAILED' },
  );

  for (const hostVersion of [plugin.version, '0.0.0']) {
    const result = await getInstallStatus({
      homeDirectory,
      async runCodex(args) {
        if (args[1] === 'marketplace') {
          return JSON.stringify({ marketplaces });
        }
        assert.deepEqual(args, LIST_PLUGINS);
        return JSON.stringify({ installed: [{ ...plugin, version: hostVersion }] });
      },
    });

    assert.equal(result.resources, 'complete');
    assert.equal(result.publication, 'pending');
    assert.equal(result.version, plugin.version);
    assert.equal(result.candidateVersion, plugin.version);
    assert.deepEqual(result.host, { state: 'enabled', version: hostVersion });
    assert.equal(result.nextAction, 'retry-attachment');
    assert.equal(result.taskVerification, 'unverified');
  }
});

test('reports host status as unconfirmed when the CLI is unavailable', async (t) => {
  const { homeDirectory } = await installFixture(t);
  const result = await getInstallStatus({
    homeDirectory,
    async runCodex(args) {
      assert.deepEqual(args, LIST_MARKETPLACES);
      throw Object.assign(new Error('spawn codex ENOENT'), { code: 'ENOENT' });
    },
  });

  assert.equal(result.resources, 'complete');
  assert.equal(result.publication, 'attached');
  assert.deepEqual(result.host, {
    state: 'unconfirmed',
    marketplace: 'unconfirmed',
    action: 'list-sources',
    code: 'CODEX_UNAVAILABLE',
  });
  assert.equal(result.nextAction, 'check-host');
});

test('reports a symlinked target without inspecting the linked directory', async (t) => {
  const { homeDirectory, targetDirectory } = await setupStatus(t);
  const outside = join(homeDirectory, 'user-plugin');
  await mkdir(outside);
  await writeFile(join(outside, 'notes.txt'), 'keep me\n');
  await mkdir(join(targetDirectory, '..'), { recursive: true });
  await symlink(outside, targetDirectory, 'dir');
  const calls: string[][] = [];

  const result = await getInstallStatus({
    homeDirectory,
    async runCodex(args) {
      calls.push([...args]);
      return '{"marketplaces":[]}';
    },
  });

  assert.equal(result.resources, 'unverified');
  assert.equal(result.publication, 'unverified');
  assert.equal(result.version, null);
  assert.equal(result.conflict, 'INVALID_TARGET');
  assert.deepEqual(result.host, { state: 'not-checked' });
  assert.equal(result.nextAction, 'resolve-conflict');
  assert.equal(await readFile(join(outside, 'notes.txt'), 'utf8'), 'keep me\n');
  assert.deepEqual(calls, []);
});

test('reports a target whose ownership record points to another install', async (t) => {
  const { homeDirectory, targetDirectory, recordPath } = await installFixture(t);
  const alteredRecord = JSON.stringify({
    client: 'codex',
    targetDirectory: join(homeDirectory, 'other-plugin'),
    marketplaceName: 'praxis-local',
    version: '0.1.0',
    status: 'attached',
  });
  await writeFile(recordPath, alteredRecord);

  const result = await getInstallStatus({
    homeDirectory,
    async runCodex() {
      assert.fail('Status should stop before querying Codex when target ownership is invalid.');
    },
  });

  assert.equal(result.targetDirectory, targetDirectory);
  assert.equal(result.resources, 'unverified');
  assert.equal(result.version, null);
  assert.equal(result.conflict, 'TARGET_UNOWNED');
  assert.equal(result.nextAction, 'resolve-conflict');
  assert.equal(await readFile(recordPath, 'utf8'), alteredRecord);
});

test('reports no installation when both the local target and marketplace are absent', async (t) => {
  const { homeDirectory } = await setupStatus(t);

  const result = await getInstallStatus({
    homeDirectory,
    async runCodex(args) {
      assert.deepEqual(args, LIST_MARKETPLACES);
      return '{"marketplaces":[]}';
    },
  });

  assert.equal(result.resources, 'absent');
  assert.equal(result.publication, 'absent');
  assert.equal(result.version, null);
  assert.deepEqual(result.host, { state: 'unregistered' });
  assert.equal(result.nextAction, 'install');
  assert.deepEqual(await readdir(homeDirectory), ['.codex']);
});

test('reports missing current-version source guidance as a repair even when Codex is enabled', async (t) => {
  const { homeDirectory, targetDirectory, marketplaces, plugin } = await installFixture(t);
  const missing = join(targetDirectory, 'references', 'guidance', 'implementation.md');
  await rm(missing);

  const result = await getInstallStatus({
    homeDirectory,
    async runCodex(args) {
      if (args[1] === 'marketplace') {
        return JSON.stringify({ marketplaces });
      }
      return JSON.stringify({ installed: [plugin] });
    },
  });

  assert.equal(result.resources, 'incomplete');
  assert.equal(result.version, plugin.version);
  assert.equal(result.candidateVersion, plugin.version);
  assert.deepEqual(result.host, { state: 'enabled', version: plugin.version });
  assert.equal(result.nextAction, 'repair-files');
  assert.equal(result.taskVerification, 'unverified');
  await assert.rejects(stat(missing), { code: 'ENOENT' });
});

test('reports a registered marketplace whose installed plugin list is empty', async (t) => {
  const { homeDirectory, marketplaces } = await installFixture(t);
  const result = await getInstallStatus({
    homeDirectory,
    async runCodex(args) {
      if (args[1] === 'marketplace') {
        return JSON.stringify({ marketplaces });
      }
      return '{"installed":[]}';
    },
  });

  assert.deepEqual(result.host, { state: 'registered' });
  assert.equal(result.nextAction, 'retry-attachment');
});

test('reports malformed plugin details as unconfirmed after verifying marketplace registration', async (t) => {
  const { homeDirectory, marketplaces, plugin } = await installFixture(t);
  const result = await getInstallStatus({
    homeDirectory,
    async runCodex(args) {
      if (args[1] === 'marketplace') {
        return JSON.stringify({ marketplaces });
      }
      return JSON.stringify({ installed: [{ ...plugin, enabled: 'true' }] });
    },
  });

  assert.deepEqual(result.host, {
    state: 'unconfirmed',
    marketplace: 'registered',
    action: 'list-plugins',
    code: 'INVALID_HOST_RESPONSE',
  });
  assert.equal(result.nextAction, 'check-host');
});

test('reports a conflicting Codex marketplace while preserving verified local facts', async (t) => {
  const { homeDirectory } = await installFixture(t);
  const foreignRoot = join(homeDirectory, 'other-marketplace');
  const result = await getInstallStatus({
    homeDirectory,
    async runCodex(args) {
      assert.deepEqual(args, LIST_MARKETPLACES);
      return JSON.stringify({
        marketplaces: [
          {
            name: 'praxis-local',
            root: foreignRoot,
            marketplaceSource: { sourceType: 'local', source: foreignRoot },
          },
        ],
      });
    },
  });

  assert.equal(result.resources, 'complete');
  assert.equal(result.conflict, 'SOURCE_CONFLICT');
  assert.deepEqual(result.host, { state: 'source-conflict' });
  assert.equal(result.nextAction, 'resolve-conflict');
});

for (const enabled of [true, false]) {
  test(`separates Skill availability, hook files and ${enabled ? 'unknown trust' : 'disabled hooks'}`, async (t) => {
    const fixture = await installFixture(t);
    const result = await getInstallStatus({
      homeDirectory: fixture.homeDirectory,
      async runCodex(args) {
        return JSON.stringify(
          args[1] === 'marketplace'
            ? { marketplaces: fixture.marketplaces }
            : { installed: [{ ...fixture.plugin, enabled }] },
        );
      },
    });
    assert.partialDeepStrictEqual(result, {
      skills: 'complete',
      hooks: { deployment: 'complete', state: enabled ? 'unknown' : 'disabled' },
      taskVerification: 'unverified',
    });
  });
}

test('missing hook script keeps Skills available and requests same-version repair', async (t) => {
  const fixture = await installFixture(t);
  await rm(join(fixture.targetDirectory, 'hooks', 'record.mjs'), { force: true });
  const result = await getInstallStatus({
    homeDirectory: fixture.homeDirectory,
    async runCodex(args) {
      return JSON.stringify(
        args[1] === 'marketplace'
          ? { marketplaces: fixture.marketplaces }
          : { installed: [fixture.plugin] },
      );
    },
  });
  assert.partialDeepStrictEqual(result, {
    skills: 'complete',
    resources: 'incomplete',
    hooks: { deployment: 'incomplete', state: 'unknown' },
    nextAction: 'repair-files',
  });
});

for (const state of ['available', 'pending-trust', 'disabled', 'unknown'] as const) {
  test(`reports verified hook state ${state} without claiming task execution`, async (t) => {
    const fixture = await installFixture(t);
    const result = await getInstallStatus({
      homeDirectory: fixture.homeDirectory,
      readHookState: async () => state,
      async runCodex(args) {
        return JSON.stringify(
          args[1] === 'marketplace'
            ? { marketplaces: fixture.marketplaces }
            : { installed: [fixture.plugin] },
        );
      },
    });
    assert.partialDeepStrictEqual(result, {
      hooks: { deployment: 'complete', state },
      taskVerification: 'unverified',
    });
  });
}
