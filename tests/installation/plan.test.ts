import assert from 'node:assert/strict';
import {
  access,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  generateCodexPlugin,
  resolveCodexMarketplaceDirectory,
  resolveCodexMarketplaceManifest,
  resolveCodexPluginDirectory,
} from '../../src/hosts/codex.js';
import {
  applyInstall,
  previewInstall,
  previewLocalInstall,
  selectResources,
} from '../../src/installation.js';

const selection = { client: 'codex' } as const;
const PACKAGE_DIRECTORY = fileURLToPath(new URL('../../../', import.meta.url));
const originalConfig = Buffer.from('[plugins."existing@local"]\nenabled = true\n');
const LIST_SOURCES = 'plugin marketplace list --json';
const LIST_PLUGINS = 'plugin list --marketplace praxis-local --json';
const SOURCE_HELP = 'plugin marketplace add --help';
const PLUGIN_HELP = 'plugin add --help';

function registeredMarketplace(root: string) {
  return JSON.stringify({
    marketplaces: [
      { name: 'praxis-local', root, marketplaceSource: { sourceType: 'local', source: root } },
    ],
  });
}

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

async function localFixture(t: TestContext) {
  const { directory, paths } = await fixture(t);
  const homeDirectory = await realpath(directory);
  const root = resolveCodexMarketplaceDirectory(homeDirectory);
  const targetDirectory = resolveCodexPluginDirectory(root);
  const packageDirectory = await mkdtemp(join(homeDirectory, 'candidate-'));
  await cp(join(PACKAGE_DIRECTORY, 'content'), join(packageDirectory, 'content'), {
    recursive: true,
  });
  await writeFile(join(packageDirectory, 'package.json'), '{"version":"2.0.0"}\n');
  const recordPath = join(targetDirectory, '.praxis-install.json');

  async function installLocalVersion(version: string, status: 'pending' | 'attached') {
    const selected = selectResources(selection);
    assert.ok(selected.ok);
    await mkdir(join(root, '..'), { recursive: true });
    await generateCodexPlugin(selected.value.resources, root, PACKAGE_DIRECTORY);
    await writeFile(
      recordPath,
      JSON.stringify({
        client: 'codex',
        version,
        status,
        marketplaceName: 'praxis-local',
        targetDirectory,
      }),
    );
  }
  return {
    homeDirectory,
    packageDirectory,
    root,
    targetDirectory,
    recordPath,
    installLocalVersion,
    config: paths.hostConfigPath,
  };
}

for (const problem of ['PACKAGE_RESOURCE_MISSING', 'INVALID_PLUGIN_REFERENCE']) {
  test(`blocks ${problem} in the package preview and preserves the old installation`, async (t) => {
    const setup = await localFixture(t);
    await setup.installLocalVersion('1.0.0', 'attached');
    const workflow = 'content/workflows/verify.md';
    if (problem === 'PACKAGE_RESOURCE_MISSING') {
      await rm(join(setup.packageDirectory, workflow));
    } else {
      await writeFile(join(setup.packageDirectory, workflow), '[Missing](missing.md)\n');
    }
    const sentinel = join(setup.targetDirectory, 'local-edit.txt');
    await writeFile(sentinel, 'keep this\n');
    const originalRecord = await readFile(setup.recordPath);
    const calls: string[][] = [];
    const options = {
      ...setup,
      runCodex: async (args: readonly string[]) => {
        calls.push([...args]);
        return '{"marketplaces":[]}';
      },
    };

    const result = await previewLocalInstall(selection, options);

    assert.ok(result.ok);
    assert.partialDeepStrictEqual(result.value, {
      candidateVersion: '2.0.0',
      deployment: 'none',
      limitations: [problem],
    });
    assert.deepEqual(result.value.hostActions, []);
    assert.match(JSON.stringify(result.value), /verify\.md/);
    if (problem === 'INVALID_PLUGIN_REFERENCE') {
      assert.match(JSON.stringify(result.value), /missing\.md/);
    }
    assert.equal(await readFile(sentinel, 'utf8'), 'keep this\n');
    assert.deepEqual(await readFile(setup.recordPath), originalRecord);
    assert.deepEqual(await readFile(setup.config), originalConfig);
    assert.deepEqual(calls, []);
  });
}

for (const [failedProbe, dependency] of [
  [SOURCE_HELP, 'codex plugin marketplace add --json'],
  [PLUGIN_HELP, 'codex plugin add'],
] as const) {
  test(`blocks a host missing the required install capability ${dependency}`, async (t) => {
    const setup = await localFixture(t);
    const calls: string[] = [];
    const options = {
      ...setup,
      runCodex: async (args: readonly string[]) => {
        const command = args.join(' ');
        calls.push(command);
        if (command === LIST_SOURCES) return '{"marketplaces":[]}';
        if (command === SOURCE_HELP) {
          return (
            'Usage: codex plugin marketplace add [OPTIONS] <SOURCE>\n' +
            (failedProbe === SOURCE_HELP ? '      --json-lines\n' : '      --json\n')
          );
        }
        assert.equal(command, failedProbe);
        throw new Error('unrecognized subcommand add');
      },
    };
    const result = await previewLocalInstall(selection, options);

    assert.ok(result.ok);
    assert.equal(result.value.deployment, 'none');
    assert.deepEqual(result.value.limitations, ['CODEX_CAPABILITY_UNAVAILABLE']);
    assert.deepEqual(result.value.hostActions, []);
    assert.match(JSON.stringify(result.value), new RegExp(dependency));
    assert.deepEqual(
      calls,
      failedProbe === SOURCE_HELP
        ? [LIST_SOURCES, SOURCE_HELP]
        : [LIST_SOURCES, SOURCE_HELP, PLUGIN_HELP],
    );
    assert.deepEqual(await readFile(setup.config), originalConfig);
    await assert.rejects(access(setup.root), { code: 'ENOENT' });
  });
}

test('blocks installation when the Codex CLI is missing', async (t) => {
  const setup = await localFixture(t);
  const result = await previewLocalInstall(selection, {
    ...setup,
    runCodex: async (args) => {
      assert.equal(args.join(' '), LIST_SOURCES);
      throw Object.assign(new Error('codex not found'), { code: 'ENOENT' });
    },
  });
  assert.ok(result.ok);
  assert.deepEqual(result.value.limitations, ['CODEX_UNAVAILABLE']);
  assert.deepEqual(result.value.hostActions, []);
  await assert.rejects(access(setup.root), { code: 'ENOENT' });
  assert.deepEqual(await readFile(setup.config), originalConfig);
});

for (const conflict of ['SOURCE_CONFLICT', 'SHARED_SOURCE'] as const) {
  test(`blocks a local installation on ${conflict} before probing commands`, async (t) => {
    const setup = await localFixture(t);
    const manifestPath = resolveCodexMarketplaceManifest(setup.root);
    const calls: string[] = [];
    if (conflict === 'SHARED_SOURCE') {
      await setup.installLocalVersion('1.0.0', 'attached');
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
      manifest.plugins.push({
        name: 'other',
        source: { source: 'local', path: './plugins/other' },
      });
      await writeFile(manifestPath, JSON.stringify(manifest));
    }
    const result = await previewLocalInstall(selection, {
      ...setup,
      runCodex: async (args) => {
        calls.push(args.join(' '));
        assert.equal(args.join(' '), LIST_SOURCES);
        return registeredMarketplace(join(setup.homeDirectory, 'foreign'));
      },
    });
    assert.ok(result.ok);
    assert.deepEqual(result.value.conflicts, [conflict]);
    assert.deepEqual(result.value.hostActions, []);
    assert.deepEqual(calls, conflict === 'SHARED_SOURCE' ? [] : [LIST_SOURCES]);
    assert.deepEqual(await readFile(setup.config), originalConfig);
  });
}

test('previews installation with required Codex plugin capabilities and no session task tools', async (t) => {
  const setup = await localFixture(t);
  const calls: string[] = [];
  const result = await previewLocalInstall(selection, {
    ...setup,
    runCodex: async (args) => {
      const command = args.join(' ');
      calls.push(command);
      if (command === LIST_SOURCES) return '{"marketplaces":[]}';
      if (command === SOURCE_HELP)
        return 'Usage: codex plugin marketplace add <SOURCE>\n  --json\n';
      assert.equal(command, PLUGIN_HELP);
      return 'Usage: codex plugin add <PLUGIN>\n';
    },
  });
  assert.ok(result.ok);
  assert.deepEqual(result.value.limitations, []);
  assert.deepEqual(result.value.hostActions, ['add-source', 'install-plugin']);
  assert.deepEqual(calls, [LIST_SOURCES, SOURCE_HELP, PLUGIN_HELP]);
  await assert.rejects(access(setup.root), { code: 'ENOENT' });
});

const maintenanceCases = [
  {
    maintenance: 'initial-install',
    installedVersion: undefined,
    deployment: 'create',
    hostActions: ['add-source', 'install-plugin'],
    calls: [LIST_SOURCES, SOURCE_HELP, PLUGIN_HELP],
  },
  {
    maintenance: 'replace-version',
    installedVersion: '1.0.0',
    deployment: 'replace',
    hostActions: ['refresh-plugin'],
    calls: [LIST_SOURCES, PLUGIN_HELP],
  },
  {
    maintenance: 'repair-files',
    installedVersion: '2.0.0',
    deployment: 'replace',
    hostActions: ['refresh-plugin'],
    calls: [LIST_SOURCES, PLUGIN_HELP],
  },
  {
    maintenance: 'retry-attachment',
    installedVersion: '2.0.0',
    deployment: 'none',
    hostActions: ['refresh-plugin'],
    calls: [LIST_SOURCES, PLUGIN_HELP],
  },
  {
    maintenance: 'unchanged',
    installedVersion: '2.0.0',
    deployment: 'none',
    hostActions: [],
    calls: [LIST_SOURCES, LIST_PLUGINS],
  },
] as const;

for (const {
  maintenance,
  installedVersion,
  deployment,
  hostActions,
  calls: expectedCalls,
} of maintenanceCases) {
  test(`plans ${maintenance} using the installed and candidate versions`, async (t) => {
    const setup = await localFixture(t);
    const status = maintenance === 'retry-attachment' ? 'pending' : 'attached';
    if (installedVersion !== undefined) {
      await setup.installLocalVersion(installedVersion, status);
    }
    if (maintenance === 'repair-files') {
      await rm(join(setup.targetDirectory, 'references', 'workflows', 'verify.md'));
    }
    const calls: string[] = [];
    const options = {
      ...setup,
      runCodex: async (args: readonly string[]) => {
        const command = args.join(' ');
        calls.push(command);
        switch (command) {
          case LIST_SOURCES:
            return installedVersion ? registeredMarketplace(setup.root) : '{"marketplaces":[]}';
          case LIST_PLUGINS:
            return JSON.stringify({
              installed: [
                {
                  pluginId: 'praxis@praxis-local',
                  installed: true,
                  enabled: true,
                  version: installedVersion,
                  source: { source: 'local', path: setup.targetDirectory },
                },
              ],
            });
          case SOURCE_HELP:
            return 'Usage: codex plugin marketplace add <SOURCE>\n  --json\n';
          case PLUGIN_HELP:
            return 'Usage: codex plugin add <PLUGIN>\n';
          case 'plugin add praxis@praxis-local':
            assert.equal(maintenance, 'retry-attachment');
            return '';
          default:
            throw new Error(`Unexpected Codex command ${command}`);
        }
      },
    };
    const result = await previewLocalInstall(selection, options);

    assert.ok(result.ok);
    assert.partialDeepStrictEqual(result.value, {
      maintenance,
      candidateVersion: '2.0.0',
      deployment,
      hostActions,
      clearsLocalFiles: deployment === 'replace',
    });
    assert.equal(Reflect.get(result.value, 'installedVersion'), installedVersion);
    assert.ok(result.value.resources.some(({ id }) => id === 'workflow:verify'));
    assert.deepEqual(calls, expectedCalls);
    assert.deepEqual(await readFile(setup.config), originalConfig);

    if (maintenance === 'retry-attachment' || maintenance === 'unchanged') {
      const sentinel = join(setup.targetDirectory, 'local-edit.txt');
      await writeFile(sentinel, 'preserve local file\n');
      const record = await readFile(setup.recordPath, 'utf8');
      const callsBeforeApply = calls.length;
      await applyInstall(result.value, options);
      assert.equal(await readFile(sentinel, 'utf8'), 'preserve local file\n');
      assert.deepEqual(
        calls.slice(callsBeforeApply).filter((command) => !command.includes(' list ')),
        maintenance === 'retry-attachment' ? ['plugin add praxis@praxis-local'] : [],
      );
      const updatedRecord = await readFile(setup.recordPath, 'utf8');
      if (maintenance === 'unchanged') {
        assert.equal(updatedRecord, record);
      } else {
        assert.deepEqual(JSON.parse(updatedRecord), { ...JSON.parse(record), status: 'attached' });
      }
    }
  });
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
  assert.deepEqual(result.value.entries, ['debug', 'develop', 'investigate', 'review', 'verify']);
  assert.deepEqual(
    result.value.resources.map(({ id }) => id),
    [
      'guidance:backend',
      'guidance:boundaries',
      'guidance:database',
      'guidance:design',
      'guidance:frontend',
      'guidance:implementation',
      'guidance:modules',
      'guidance:python',
      'guidance:react',
      'guidance:rust',
      'guidance:tdd',
      'guidance:typescript',
      'guidance:verification',
      'guidance:writing',
      'skill:debug',
      'skill:develop',
      'skill:investigate',
      'skill:review',
      'skill:verify',
      'workflow:index',
      'workflow:debug',
      'workflow:develop',
      'workflow:investigate',
      'workflow:review',
      'workflow:verify',
    ],
  );
  assert.equal(result.value.deployment, 'create');
  assert.deepEqual(result.value.hostActions, ['add-source', 'install-plugin']);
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
