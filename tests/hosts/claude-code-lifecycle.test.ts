import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  applyClaudeCodeHostActions,
  getClaudeCodeInstalledPlugin,
  inspectClaudeCodeSourceUsage,
  checkClaudeCodeInstallCommands,
} from '../../src/hosts/claude-code-lifecycle.js';
import { setupClaudeCodeCli } from '../cli/claude-code-fixture.js';

test('installs and reads back the user plugin using explicit scoped JSON commands', async (t) => {
  const fixture = await setupClaudeCodeCli(t);
  await mkdir(join(fixture.target, '.claude-plugin'), { recursive: true });
  await writeFile(
    join(fixture.target, '.claude-plugin/plugin.json'),
    '{"name":"praxis","version":"1.0.0"}',
  );
  await applyClaudeCodeHostActions(
    fixture.marketplace,
    ['add-source', 'install-plugin'],
    fixture.run,
  );
  assert.deepEqual(await getClaudeCodeInstalledPlugin(fixture.marketplace, fixture.run), {
    version: '1.0.0',
    enabled: true,
  });
  const state = JSON.parse(await readFile(fixture.config, 'utf8'));
  assert.equal(state.unrelated, 'keep me');
  const calls = await readFile(fixture.hostLog, 'utf8');
  assert.match(calls, /plugin marketplace add .* --scope user --json/);
  assert.match(calls, /plugin install praxis@praxis-local --scope user --json/);
});

test('retries disabled installation and refreshes only the user plugin without re-registering', async (t) => {
  const fixture = await setupClaudeCodeCli(t);
  await mkdir(join(fixture.target, '.claude-plugin'), { recursive: true });
  await writeFile(
    join(fixture.target, '.claude-plugin/plugin.json'),
    '{"name":"praxis","version":"2.0.0"}',
  );
  const otherPlugins = [
    { id: 'praxis@praxis-local', scope: 'project', enabled: true, version: '0.5.0' },
  ];
  await writeFile(
    fixture.config,
    JSON.stringify({
      root: fixture.marketplace,
      installed: true,
      enabled: false,
      hostVersion: '1.0.0',
      otherPlugins,
    }),
  );
  await applyClaudeCodeHostActions(
    fixture.marketplace,
    ['add-source', 'refresh-plugin'],
    fixture.run,
  );
  assert.deepEqual(await getClaudeCodeInstalledPlugin(fixture.marketplace, fixture.run), {
    version: '2.0.0',
    enabled: true,
  });
  await applyClaudeCodeHostActions(
    fixture.marketplace,
    ['add-source', 'install-plugin'],
    fixture.run,
  );
  const calls = await readFile(fixture.hostLog, 'utf8');
  assert.doesNotMatch(calls, /marketplace add|plugin install/);
  assert.match(calls, /plugin update praxis@praxis-local --scope user --json/);
  assert.match(calls, /plugin enable praxis@praxis-local --scope user --json/);
  assert.deepEqual(JSON.parse(await readFile(fixture.config, 'utf8')).otherPlugins, otherPlugins);
});

for (const [label, otherPlugins, expectedUsage] of [
  ['exclusive', [], 'exclusive'],
  ['shared', [{ id: 'other@praxis-local', scope: 'user', enabled: true }], 'shared'],
  [
    'other-scope',
    [{ id: 'praxis@praxis-local', scope: 'project', enabled: true }],
    'plugin-in-use',
  ],
] as const) {
  test(`uninstalls only the user entry and retains ${label} source consumers`, async (t) => {
    const fixture = await setupClaudeCodeCli(t);
    await mkdir(join(fixture.target, '.claude-plugin'), { recursive: true });
    await writeFile(
      join(fixture.target, '.claude-plugin/plugin.json'),
      '{"name":"praxis","version":"1.0.0"}',
    );
    await writeFile(
      fixture.config,
      JSON.stringify({ root: fixture.marketplace, enabled: true, otherPlugins }),
    );
    assert.equal(
      await inspectClaudeCodeSourceUsage(fixture.marketplace, fixture.run),
      expectedUsage,
    );
    const removal = applyClaudeCodeHostActions(
      fixture.marketplace,
      ['uninstall-plugin', 'remove-source'],
      fixture.run,
    );
    if (expectedUsage === 'exclusive') await removal;
    else await assert.rejects(removal, { code: 'SOURCE_CONFLICT', action: 'remove-source' });
    assert.equal(await getClaudeCodeInstalledPlugin(fixture.marketplace, fixture.run), null);
    const state = JSON.parse(await readFile(fixture.config, 'utf8'));
    assert.deepEqual(state.otherPlugins, otherPlugins);
    assert.equal(state.root, expectedUsage === 'exclusive' ? undefined : fixture.marketplace);
    const calls = await readFile(fixture.hostLog, 'utf8');
    assert.match(calls, /plugin uninstall praxis@praxis-local --scope user --json --keep-data/);
    if (expectedUsage !== 'exclusive') assert.doesNotMatch(calls, /marketplace remove/);
  });
}

test('checks scoped JSON capabilities before any attachment writes', async () => {
  const calls: readonly string[][] = [];
  await assert.rejects(
    checkClaudeCodeInstallCommands(['install-plugin'], async (args) => {
      (calls as string[][]).push([...args]);
      return 'Usage: claude plugin install [options] <plugin>\n  --json';
    }),
    { code: 'CLAUDE_CODE_CAPABILITY_UNAVAILABLE', action: 'install-plugin' },
  );
  assert.deepEqual(calls, [['plugin', 'install', '--help']]);
});

test('missing CLI and unreadable lists fail before writes', async () => {
  const missing = Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' });
  await assert.rejects(
    applyClaudeCodeHostActions('/tmp/praxis', ['add-source'], async () => {
      throw missing;
    }),
    { code: 'CLAUDE_CODE_UNAVAILABLE', cause: missing },
  );
  for (const response of ['not JSON', '{}', '[null]', '[{"name":"praxis-local"}]']) {
    const calls: string[][] = [];
    await assert.rejects(
      applyClaudeCodeHostActions('/tmp/praxis', ['add-source'], async (args) => {
        calls.push([...args]);
        return response;
      }),
    );
    assert.deepEqual(calls, [['plugin', 'marketplace', 'list', '--json']]);
  }
});

test('installation policy failure keeps registered source and retries without changing unrelated state', async (t) => {
  const fixture = await setupClaudeCodeCli(t);
  await mkdir(join(fixture.target, '.claude-plugin'), { recursive: true });
  await writeFile(
    join(fixture.target, '.claude-plugin/plugin.json'),
    '{"name":"praxis","version":"1.0.0"}',
  );
  await writeFile(fixture.config, '{"unrelated":"keep me","rejectPluginAdd":true}');
  await assert.rejects(
    applyClaudeCodeHostActions(fixture.marketplace, ['add-source', 'install-plugin'], fixture.run),
    { code: 'POLICY_DENIED', action: 'install-plugin' },
  );
  const state = JSON.parse(await readFile(fixture.config, 'utf8'));
  assert.equal(state.root, fixture.marketplace);
  assert.equal(state.unrelated, 'keep me');
  delete state.rejectPluginAdd;
  await writeFile(fixture.config, JSON.stringify(state));
  await applyClaudeCodeHostActions(
    fixture.marketplace,
    ['add-source', 'install-plugin'],
    fixture.run,
  );
  assert.deepEqual(await getClaudeCodeInstalledPlugin(fixture.marketplace, fixture.run), {
    version: '1.0.0',
    enabled: true,
  });
});

test('successful command exit cannot hide a failed JSON outcome or missing readback', async (t) => {
  const fixture = await setupClaudeCodeCli(t);
  await mkdir(join(fixture.target, '.claude-plugin'), { recursive: true });
  await writeFile(
    join(fixture.target, '.claude-plugin/plugin.json'),
    '{"name":"praxis","version":"1.0.0"}',
  );
  await writeFile(
    fixture.config,
    JSON.stringify({ root: fixture.marketplace, deferPluginAdd: true }),
  );
  await assert.rejects(
    applyClaudeCodeHostActions(fixture.marketplace, ['install-plugin'], fixture.run),
    { code: 'INVALID_HOST_RESPONSE', action: 'install-plugin' },
  );
  await assert.rejects(
    applyClaudeCodeHostActions(fixture.marketplace, ['install-plugin'], async (args) => {
      if (args[1] === 'install')
        return 'Progress\n{"command":"install","outcome":"failed","message":"Denied by policy"}\n';
      return fixture.run(args);
    }),
    { code: 'POLICY_DENIED', action: 'install-plugin' },
  );
});

test('unknown user scope, version, enabled state, or source never becomes verified attachment', async () => {
  const base = {
    id: 'praxis@praxis-local',
    scope: 'user',
    enabled: true,
    version: '1.0.0',
    readFromFolder: '/tmp/praxis/plugins/praxis',
  };
  for (const field of ['scope', 'version', 'enabled', 'readFromFolder']) {
    const entry: Record<string, unknown> = { ...base };
    delete entry[field];
    await assert.rejects(
      getClaudeCodeInstalledPlugin('/tmp/praxis', async () => JSON.stringify([entry])),
      { code: 'INVALID_HOST_RESPONSE', action: 'list-plugins' },
    );
  }
  await assert.rejects(
    getClaudeCodeInstalledPlugin('/tmp/praxis', async () => JSON.stringify([base, base])),
    { code: 'INVALID_HOST_RESPONSE' },
  );
  await assert.rejects(
    getClaudeCodeInstalledPlugin('/tmp/praxis', async () =>
      JSON.stringify([{ ...base, readFromFolder: '/tmp/other' }]),
    ),
    { code: 'INVALID_HOST_RESPONSE' },
  );
});

test('enabled user readback uses folder version and ignores project install and builtins', async () => {
  const list = [
    { id: 'builtin@builtin', enabled: true },
    { id: 'praxis@praxis-local', scope: 'project', version: '0.1.0', enabled: false },
    {
      id: 'praxis@praxis-local',
      scope: 'user',
      version: '1.0.0',
      folderVersion: '2.0.0',
      enabled: true,
      readFromFolder: '/tmp/praxis/plugins/praxis',
    },
  ];
  assert.deepEqual(
    await getClaudeCodeInstalledPlugin('/tmp/praxis', async () => JSON.stringify(list)),
    { version: '2.0.0', enabled: true },
  );
});

test('retains the plugin folder when host reports project enablement on a user installation', async () => {
  const run = async (args: readonly string[]) =>
    JSON.stringify(
      args[1] === 'marketplace'
        ? [{ name: 'praxis-local', source: 'directory', path: '/tmp/praxis' }]
        : [{ id: 'praxis@praxis-local', scope: 'user', projectEnabled: true }],
    );
  assert.equal(await inspectClaudeCodeSourceUsage('/tmp/praxis', run), 'plugin-in-use');
});

test('checks source consumers again after the last approval callback before source removal', async (t) => {
  const fixture = await setupClaudeCodeCli(t);
  await writeFile(fixture.config, JSON.stringify({ root: fixture.marketplace }));
  await assert.rejects(
    applyClaudeCodeHostActions(fixture.marketplace, ['remove-source'], fixture.run, async () => {
      await writeFile(
        fixture.config,
        JSON.stringify({
          root: fixture.marketplace,
          otherPlugins: [{ id: 'other@praxis-local', scope: 'user' }],
        }),
      );
    }),
    { code: 'SOURCE_CONFLICT', action: 'remove-source' },
  );
  assert.doesNotMatch(await readFile(fixture.hostLog, 'utf8'), /marketplace remove/);
});

test('enabled local folder without an effective folder version is unknown, while disabled entries remain recoverable', async () => {
  const entry = {
    id: 'praxis@praxis-local',
    scope: 'user',
    enabled: true,
    version: '1.0.0',
    readFromFolder: '/tmp/praxis/plugins/praxis',
  };
  await assert.rejects(
    getClaudeCodeInstalledPlugin('/tmp/praxis', async () => JSON.stringify([entry])),
    { code: 'INVALID_HOST_RESPONSE', action: 'list-plugins' },
  );
  assert.deepEqual(
    await getClaudeCodeInstalledPlugin('/tmp/praxis', async () =>
      JSON.stringify([{ ...entry, enabled: false }]),
    ),
    { version: '1.0.0', enabled: false },
  );
});

test('rejects a same-name marketplace redirected between confirmation and host installation', async (t) => {
  const fixture = await setupClaudeCodeCli(t);
  await writeFile(fixture.config, JSON.stringify({ root: fixture.marketplace }));
  await assert.rejects(
    applyClaudeCodeHostActions(fixture.marketplace, ['install-plugin'], fixture.run, async () => {
      await writeFile(
        fixture.config,
        JSON.stringify({ root: join(fixture.home, 'other-marketplace') }),
      );
    }),
    { code: 'SOURCE_CONFLICT' },
  );
  assert.doesNotMatch(await readFile(fixture.hostLog, 'utf8'), /^plugin install /m);
});
