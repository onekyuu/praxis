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
  utimes,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  resolveCodexMarketplaceDirectory,
  resolveCodexMarketplaceManifest,
  resolveCodexPluginDirectory,
} from '../../src/hosts/codex.js';
import { applyInstall, previewInstall, previewLocalInstall } from '../../src/installation.js';

const PACKAGE_DIRECTORY = fileURLToPath(new URL('../../../', import.meta.url));
const LIST_MARKETPLACES = ['plugin', 'marketplace', 'list', '--json'];
const LIST_PLUGINS = ['plugin', 'list', '--marketplace', 'praxis-local', '--json'];

async function installFixture(t: TestContext, legacyVersion?: '0.1.0' | '0.1.1' | '0.7.2') {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'praxis-reapply-'));
  t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const homeDirectory = await realpath(temporaryDirectory);
  const root = resolveCodexMarketplaceDirectory(homeDirectory);
  const targetDirectory = resolveCodexPluginDirectory(root);
  const paths = { targetDirectory, hostConfigPath: join(homeDirectory, '.codex', 'config.toml') };
  const calls: string[][] = [];
  const marketplaceSource = { sourceType: 'local', source: root };
  let registered = false;
  let installedVersion: unknown = legacyVersion;

  async function runCodex(args: readonly string[]): Promise<string> {
    calls.push([...args]);
    if (args.join(' ') === 'plugin add --help') return 'Usage: codex plugin add <PLUGIN>\n';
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
        await readFile(join(targetDirectory, '.codex-plugin/plugin.json'), 'utf8'),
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
  async function previewCandidate(installOptions = options) {
    const result = await previewLocalInstall({ client: 'codex' }, installOptions);
    assert.ok(result.ok);
    assert.deepEqual(result.value.conflicts, []);
    assert.deepEqual(result.value.limitations, []);
    calls.length = 0;
    return result.value;
  }
  if (legacyVersion) {
    const catalog = resolveCodexMarketplaceManifest(root);
    await mkdir(dirname(catalog), { recursive: true });
    await writeFile(
      catalog,
      JSON.stringify({
        name: 'praxis-local',
        plugins: [{ name: 'praxis', source: { source: 'local', path: './plugins/praxis' } }],
      }),
    );
    const legacyWorkflows = legacyVersion !== '0.1.0';
    const entries = legacyWorkflows
      ? ['debug', 'develop', 'investigate', 'review', 'verify']
      : ['debug', 'develop', 'review'];
    if (legacyVersion === '0.7.2') entries.push('setup-git', 'setup-models', 'setup-project');
    if (legacyWorkflows) {
      const workflows = join(targetDirectory, 'references', 'workflows');
      await mkdir(workflows, { recursive: true });
      const index = entries.map((entry) => `- [${entry}](${entry}.md)`).join('\n');
      await writeFile(join(workflows, 'README.md'), `# Workflows\n\n${index}\n`);
      for (const entry of entries) {
        await writeFile(join(workflows, `${entry}.md`), `# Legacy ${entry} workflow\n`);
      }
    }
    for (const entry of entries) {
      const skill = join(targetDirectory, 'skills', entry, 'SKILL.md');
      await mkdir(dirname(skill), { recursive: true });
      const references = ['[Guidance](../../references/guidance/README.md)'];
      if (legacyWorkflows) references.push(`[Workflow](../../references/workflows/${entry}.md)`);
      await writeFile(skill, `# ${entry}\n\n${references.join('\n')}\n`);
    }
    await cp(
      join(PACKAGE_DIRECTORY, 'content', 'guidance'),
      join(targetDirectory, 'references', 'guidance'),
      { recursive: true },
    );
    await writeFile(
      join(targetDirectory, 'plugin.json'),
      JSON.stringify({ name: 'praxis', version: legacyVersion }),
    );
    await writeFile(
      join(targetDirectory, '.praxis-install.json'),
      JSON.stringify({
        client: 'codex',
        version: legacyVersion,
        targetDirectory,
        marketplaceName: 'praxis-local',
        status: 'attached',
      }),
    );
    registered = true;
  } else {
    await applyInstall(await preview(), options);
  }
  calls.length = 0;
  return {
    calls,
    options,
    preview,
    previewCandidate,
    root,
    targetDirectory,
    hostVersion: () => installedVersion,
  };
}

test('repairs the same-version Codex installation that exposed only Skills', async (t) => {
  const { options, previewCandidate, targetDirectory } = await installFixture(t);
  await cp(
    join(targetDirectory, '.codex-plugin/plugin.json'),
    join(targetDirectory, 'plugin.json'),
  );
  await rm(join(targetDirectory, '.codex-plugin'), { recursive: true });
  await rm(join(targetDirectory, 'hooks'), { recursive: true });
  const preview = await previewCandidate();
  assert.equal(preview.maintenance, 'repair-files');
  assert.equal((await applyInstall(preview, options)).hookDefinitionsChanged, true);
  await assert.rejects(stat(join(targetDirectory, 'plugin.json')), { code: 'ENOENT' });
  await stat(join(targetDirectory, '.codex-plugin/plugin.json'));
});
test('leaves an attached and complete same-version installation untouched', async (t) => {
  const { calls, options, previewCandidate, root, targetDirectory } = await installFixture(t);
  const skill = join(targetDirectory, 'skills', 'source-guidance', 'SKILL.md');
  const extra = join(targetDirectory, 'notes.txt');
  await writeFile(skill, '# Local edits\n');
  await writeFile(extra, 'keep me\n');
  const trackedPaths = [
    root,
    targetDirectory,
    join(targetDirectory, '.praxis-install.json'),
    skill,
    extra,
    join(targetDirectory, 'references', 'guidance', 'design.md'),
    join(targetDirectory, 'references', 'guidance', 'implementation.md'),
  ];
  const timestamp = new Date('2020-01-01T00:00:00Z');
  for (const path of trackedPaths) {
    await utimes(path, timestamp, timestamp);
  }
  const before = await Promise.all(trackedPaths.map((path) => stat(path)));

  const confirmed = await previewCandidate();
  assert.equal(confirmed.maintenance, 'unchanged');
  assert.equal(confirmed.clearsLocalFiles, false);
  await applyInstall(confirmed, options);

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
  const entries = ['source-guidance', 'source-review'];
  assert.deepEqual((await readdir(join(targetDirectory, 'skills'))).sort(), entries);
  for (const entry of entries) {
    const source = await readFile(
      join(packageDirectory, 'content', 'skills', entry, 'SKILL.md'),
      'utf8',
    );
    assert.equal(
      await readFile(join(targetDirectory, 'skills', entry, 'SKILL.md'), 'utf8'),
      source.replaceAll('](../../guidance/', '](../../references/guidance/'),
    );
  }
  assert.deepEqual(await readdir(join(targetDirectory, 'references')), ['guidance']);
  const sourceDirectory = join(packageDirectory, 'content', 'guidance');
  const guidanceDirectory = join(targetDirectory, 'references', 'guidance');
  const guidanceFiles = (await readdir(sourceDirectory))
    .filter((name) => name.endsWith('.md'))
    .sort();
  assert.ok(guidanceFiles.includes('css.md'));
  assert.deepEqual((await readdir(guidanceDirectory)).sort(), guidanceFiles);
  const { version } = JSON.parse(await readFile(join(packageDirectory, 'package.json'), 'utf8'));
  for (const file of guidanceFiles) {
    const source = await readFile(join(sourceDirectory, file), 'utf8');
    const installed = await readFile(join(guidanceDirectory, file), 'utf8');
    if (file === 'README.md') {
      assert.equal(installed, source.trimEnd() + '\n\nPraxis 包版本：' + version + '\n');
    } else {
      const digest = /\n\n> 正文 SHA-256：`[a-f0-9]{64}`/g;
      assert.match(installed, digest, file);
      assert.equal(installed.replace(digest, ''), source, file);
    }
  }
}

async function assertLegacyUpgrade(t: TestContext, oldVersion: '0.1.0' | '0.1.1' | '0.7.2') {
  const { calls, options, previewCandidate, root, targetDirectory, hostVersion } =
    await installFixture(t, oldVersion);
  assert.equal(hostVersion(), oldVersion);
  const workflows = join(targetDirectory, 'references', 'workflows');
  if (oldVersion === '0.1.0') {
    await assert.rejects(stat(workflows), { code: 'ENOENT' });
  } else {
    assert.equal(
      await readFile(join(workflows, 'review.md'), 'utf8'),
      '# Legacy review workflow\n',
    );
  }
  await assert.rejects(stat(join(workflows, 'orchestration.md')), { code: 'ENOENT' });
  const upgradedPackage = await mkdtemp(join(options.homeDirectory, 'upgrade-'));
  await cp(join(PACKAGE_DIRECTORY, 'content'), join(upgradedPackage, 'content'), {
    recursive: true,
  });
  await cp(join(PACKAGE_DIRECTORY, 'dist', 'hooks'), join(upgradedPackage, 'dist', 'hooks'), {
    recursive: true,
  });
  const updatedSkill = join(upgradedPackage, 'content', 'skills', 'source-guidance', 'SKILL.md');
  const originalSkill = await readFile(updatedSkill, 'utf8');
  await writeFile(updatedSkill, originalSkill + '\nNew package version.\n');
  const version = '2.0.0';
  await writeFile(join(upgradedPackage, 'package.json'), JSON.stringify({ version }));
  const localSkill = join(targetDirectory, 'skills', 'develop', 'SKILL.md');
  const extra = join(targetDirectory, 'notes.txt');
  const outside = join(root, 'notes.txt');
  const project = join(options.homeDirectory, 'project');
  const otherPlugin = join(options.homeDirectory, '.codex', 'plugins', 'other');
  for (const path of [project, otherPlugin]) {
    await mkdir(path, { recursive: true });
    await writeFile(join(path, 'keep.txt'), 'keep me\n');
  }
  await writeFile(localSkill, '# Local edits\n');
  await writeFile(extra, 'discard me\n');
  await writeFile(outside, 'keep me\n');

  const upgraded = { ...options, packageDirectory: upgradedPackage };
  const confirmed = await previewCandidate(upgraded);
  assert.partialDeepStrictEqual(confirmed, {
    candidateVersion: version,
    installedVersion: oldVersion,
    maintenance: 'replace-version',
    deployment: 'replace',
    clearsLocalFiles: true,
  });
  await applyInstall(confirmed, upgraded);

  await assertCompleteResources(targetDirectory, upgradedPackage);
  await assert.rejects(stat(workflows), { code: 'ENOENT' });
  await assert.rejects(stat(localSkill), { code: 'ENOENT' });
  assert.equal(hostVersion(), version);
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
  for (const path of [project, otherPlugin]) {
    assert.deepEqual(await readdir(path), ['keep.txt']);
    assert.equal(await readFile(join(path, 'keep.txt'), 'utf8'), 'keep me\n');
  }
  assert.deepEqual(
    calls.filter((args) => args[1] !== 'marketplace' || args[2] !== 'list'),
    [['plugin', 'add', 'praxis@praxis-local']],
  );
}

test('upgrades a phase-one installation to the two-entry source plugin and refreshes Codex', (t) =>
  assertLegacyUpgrade(t, '0.1.0'));

test('upgrades a phase-two workflow plugin and removes its retired skills and workflows', (t) =>
  assertLegacyUpgrade(t, '0.1.1'));

test('replaces all eight legacy entries with the two source skills', (t) =>
  assertLegacyUpgrade(t, '0.7.2'));

test('rebuilds the same version and refreshes Codex when shared guidance is missing', async (t) => {
  const { calls, options, previewCandidate, root, targetDirectory, hostVersion } =
    await installFixture(t);
  const guidanceFile = join(targetDirectory, 'references', 'guidance', 'implementation.md');
  const expectedGuidance = await readFile(guidanceFile, 'utf8');
  const skill = join(targetDirectory, 'skills', 'source-review', 'SKILL.md');
  const extra = join(targetDirectory, 'extra.md');
  const outside = join(root, 'keep.txt');
  const recordPath = join(targetDirectory, '.praxis-install.json');
  const originalRecord = await readFile(recordPath, 'utf8');
  await rm(guidanceFile);
  await writeFile(skill, '# Local edits\n');
  await writeFile(extra, 'discard me\n');
  await writeFile(outside, 'keep me\n');

  const confirmed = await previewCandidate();
  assert.equal(confirmed.maintenance, 'repair-files');
  assert.equal(confirmed.clearsLocalFiles, true);
  await applyInstall(confirmed, options);

  await assertCompleteResources(targetDirectory, PACKAGE_DIRECTORY);
  assert.equal(await readFile(guidanceFile, 'utf8'), expectedGuidance);
  assert.equal(hostVersion(), confirmed.candidateVersion);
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
  assert.deepEqual(await readdir(join(root, '..')), ['marketplace-local']);
});
