import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  resolveCodexMarketplaceDirectory,
  resolveCodexMarketplaceManifest,
  resolveCodexPluginDirectory,
} from '../../src/hosts/codex.js';
import {
  applyInstall,
  applyUninstall,
  previewInstall,
  previewUninstall,
} from '../../src/installation.js';

const PACKAGE_DIRECTORY = fileURLToPath(new URL('../../../', import.meta.url));
const LIST = ['plugin', 'marketplace', 'list', '--json'];
const LIST_PLUGINS = ['plugin', 'list', '--marketplace', 'praxis-local', '--json'];
const REMOVE = ['plugin', 'remove', 'praxis@praxis-local'];
const UNREGISTER = ['plugin', 'marketplace', 'remove', 'praxis-local'];

async function installFixture(t: TestContext) {
  const temporaryDirectory = await mkdtemp(join(tmpdir(), 'praxis-uninstall-'));
  t.after(() => rm(temporaryDirectory, { recursive: true, force: true }));
  const homeDirectory = await realpath(temporaryDirectory);
  const root = resolveCodexMarketplaceDirectory(homeDirectory);
  const targetDirectory = resolveCodexPluginDirectory(root);
  const hostConfigPath = join(homeDirectory, '.codex', 'config.toml');
  const manifestPath = resolveCodexMarketplaceManifest(root);
  await mkdir(join(homeDirectory, '.codex'));
  await writeFile(hostConfigPath, '# Keep unrelated settings\n');
  const calls: string[][] = [];
  const marketplace = {
    name: 'praxis-local',
    root,
    marketplaceSource: { sourceType: 'local', source: root },
  };
  let registered = false;
  let installed = false;

  async function runCodex(args: readonly string[]): Promise<string> {
    calls.push([...args]);
    if (args[1] === 'marketplace') {
      switch (args[2]) {
        case 'list':
          return JSON.stringify({ marketplaces: registered ? [marketplace] : [] });
        case 'add':
          registered = true;
          return JSON.stringify({ marketplaceName: marketplace.name, installedRoot: root });
        case 'remove':
          assert.equal(installed, false);
          registered = false;
          return '';
        default:
          assert.fail(`Unexpected marketplace command ${args}`);
      }
    }
    if (args[1] === 'remove') {
      assert.deepEqual(args, REMOVE);
      installed = false;
      return '';
    }
    if (args[1] === 'list') {
      assert.deepEqual(args, LIST_PLUGINS);
      assert.equal(installed, false);
      return '{"installed":[]}';
    }
    assert.deepEqual(args, ['plugin', 'add', 'praxis@praxis-local']);
    installed = true;
    return '';
  }

  const paths = { targetDirectory, hostConfigPath };
  const installPreview = await previewInstall({ client: 'codex' }, paths, async () => ({
    targetOwned: false,
    source: 'absent',
    limitations: [],
  }));
  assert.ok(installPreview.ok);
  const options = { homeDirectory, runCodex };
  await applyInstall(installPreview.value, { ...options, packageDirectory: PACKAGE_DIRECTORY });
  calls.length = 0;
  return { root, targetDirectory, hostConfigPath, manifestPath, options, calls };
}

test('uninstalls only Praxis and preserves a shared marketplace and its other plugin', async (t) => {
  const { root, targetDirectory, hostConfigPath, manifestPath, options, calls } =
    await installFixture(t);
  const sharedCatalog = JSON.stringify({
    name: 'praxis-local',
    plugins: [
      { name: 'praxis', source: { source: 'local', path: './plugins/praxis' } },
      { name: 'other', source: { source: 'local', path: './plugins/other' } },
    ],
  });
  await writeFile(manifestPath, sharedCatalog);
  const other = join(root, 'plugins', 'other');
  await mkdir(other);
  await writeFile(join(other, 'notes.txt'), 'keep other plugin\n');
  const outside = join(root, 'notes.txt');
  await writeFile(outside, 'keep outside file\n');
  const project = join(options.homeDirectory, 'project');
  const projectFile = join(project, 'orchestration.md');
  await mkdir(project);
  await writeFile(projectFile, 'keep project workflow\n');
  const guidance = join(targetDirectory, 'references', 'guidance');
  const implementation = join(guidance, 'implementation.md');
  assert.ok((await stat(join(guidance, 'README.md'))).isFile());
  assert.ok((await stat(join(guidance, 'verification.md'))).isFile());
  assert.ok((await stat(implementation)).isFile());
  const manual = join(targetDirectory, 'skills', 'source-guidance', 'SKILL.md');
  const extra = join(targetDirectory, 'extra.txt');
  await writeFile(manual, 'manual edits\n');
  await writeFile(extra, 'remove extra\n');
  const preview = await previewUninstall(options);
  assert.ok(preview.ok);
  assert.deepEqual(preview.value.hostActions, ['uninstall-plugin']);
  assert.equal(preview.value.removesMarketplace, false);
  assert.equal(preview.value.clearsLocalFiles, true);
  assert.equal(await readFile(manual, 'utf8'), 'manual edits\n');

  await applyUninstall(preview.value, {
    ...options,
    async runCodex(args) {
      if (args[1] === 'remove') {
        assert.equal(await readFile(manual, 'utf8'), 'manual edits\n');
        assert.equal(await readFile(extra, 'utf8'), 'remove extra\n');
      }
      return options.runCodex(args);
    },
  });

  await assert.rejects(stat(targetDirectory), { code: 'ENOENT' });
  await assert.rejects(stat(guidance), { code: 'ENOENT' });
  await assert.rejects(stat(implementation), { code: 'ENOENT' });
  assert.equal(await readFile(projectFile, 'utf8'), 'keep project workflow\n');
  assert.equal(await readFile(outside, 'utf8'), 'keep outside file\n');
  assert.equal(await readFile(manifestPath, 'utf8'), sharedCatalog);
  assert.equal(await readFile(join(other, 'notes.txt'), 'utf8'), 'keep other plugin\n');
  assert.equal(await readFile(hostConfigPath, 'utf8'), '# Keep unrelated settings\n');
  assert.deepEqual(
    calls.filter((args) => args[2] !== 'list'),
    [REMOVE],
  );

  calls.length = 0;
  const repeat = await previewUninstall(options);
  assert.ok(repeat.ok);
  assert.deepEqual(repeat.value.conflicts, []);
  await applyUninstall(repeat.value, options);
  assert.deepEqual(calls, [LIST, LIST_PLUGINS, LIST, LIST_PLUGINS]);
  assert.equal(await readFile(manifestPath, 'utf8'), sharedCatalog);
});

test('unregisters an exclusive source after plugin removal and preserves outside files', async (t) => {
  const { root, targetDirectory, manifestPath, options, calls } = await installFixture(t);
  const outside = join(root, 'notes.txt');
  await writeFile(outside, 'outside Praxis plugin\n');
  const preview = await previewUninstall(options);
  assert.ok(preview.ok);
  assert.deepEqual(preview.value.hostActions, ['uninstall-plugin', 'remove-source']);
  assert.equal(preview.value.removesMarketplace, true);

  await applyUninstall(preview.value, {
    ...options,
    async runCodex(args) {
      if (args[1] === 'remove' || args[2] === 'remove') {
        assert.ok((await stat(targetDirectory)).isDirectory());
        assert.ok((await stat(manifestPath)).isFile());
      }
      return options.runCodex(args);
    },
  });

  assert.deepEqual(
    calls.filter((args) => args[2] !== 'list'),
    [REMOVE, UNREGISTER],
  );
  await assert.rejects(stat(targetDirectory), { code: 'ENOENT' });
  await assert.rejects(stat(manifestPath), { code: 'ENOENT' });
  assert.equal(await readFile(outside, 'utf8'), 'outside Praxis plugin\n');
});

test('previews an owned removal from disk and treats a second removal as a no-op', async (t) => {
  const { root, targetDirectory, options, calls } = await installFixture(t);
  const record = join(targetDirectory, '.praxis-install.json');
  const originalRecord = await readFile(record, 'utf8');
  const first = await previewUninstall(options);
  assert.ok(first.ok);
  assert.equal(first.value.deployment, 'remove');
  assert.equal(first.value.clearsLocalFiles, true);
  assert.deepEqual(first.value.hostActions, ['uninstall-plugin', 'remove-source']);
  assert.equal(await readFile(record, 'utf8'), originalRecord);
  assert.deepEqual(calls, [LIST]);

  await applyUninstall(first.value, options);
  await assert.rejects(stat(root), { code: 'ENOENT' });
  calls.length = 0;

  const second = await previewUninstall(options);
  assert.ok(second.ok);
  assert.equal(second.value.deployment, 'none');
  assert.equal(second.value.clearsLocalFiles, false);
  assert.deepEqual(second.value.hostActions, []);
  await applyUninstall(second.value, options);

  assert.deepEqual(calls, [LIST, LIST]);
  await assert.rejects(stat(root), { code: 'ENOENT' });
});

test('reports a failed host uninstall and keeps the generated files for retry', async (t) => {
  const { targetDirectory, manifestPath, options, calls } = await installFixture(t);
  const preview = await previewUninstall(options);
  assert.ok(preview.ok);
  const record = join(targetDirectory, '.praxis-install.json');
  const original = await readFile(record, 'utf8');
  calls.length = 0;

  await assert.rejects(
    applyUninstall(preview.value, {
      ...options,
      async runCodex(args) {
        if (args[1] === 'remove') {
          calls.push([...args]);
          throw new Error('Codex refused to uninstall');
        }
        return options.runCodex(args);
      },
    }),
    {
      code: 'CODEX_COMMAND_FAILED',
      action: 'uninstall-plugin',
      step: 'uninstall-host',
      remaining: { deployment: 'previous', targetDirectory },
      nextAction: 'retry-uninstall',
    },
  );

  assert.equal(await readFile(record, 'utf8'), original);
  assert.ok((await stat(manifestPath)).isFile());
  assert.deepEqual(
    calls.filter((args) => args[2] !== 'list'),
    [REMOVE],
  );
});

test('rejects a removal when the target ownership record goes missing after preview', async (t) => {
  const { targetDirectory, options, calls } = await installFixture(t);
  const preview = await previewUninstall(options);
  assert.ok(preview.ok);
  await rm(join(targetDirectory, '.praxis-install.json'));
  const note = join(targetDirectory, 'notes.txt');
  await writeFile(note, 'keep unverified directory\n');
  calls.length = 0;

  await assert.rejects(applyUninstall(preview.value, options), { code: 'TARGET_UNOWNED' });

  const current = await previewUninstall(options);
  assert.ok(current.ok);
  assert.equal(current.value.deployment, 'none');
  assert.deepEqual(current.value.conflicts, ['TARGET_UNOWNED']);
  assert.deepEqual(calls, []);
  assert.equal(await readFile(note, 'utf8'), 'keep unverified directory\n');
});

test('rejects a confirmed removal target outside the configured home', async (t) => {
  const { options, calls } = await installFixture(t);
  const preview = await previewUninstall(options);
  assert.ok(preview.ok);
  const outside = join(options.homeDirectory, 'project');
  await mkdir(outside);
  const note = join(outside, 'notes.txt');
  await writeFile(note, 'keep project\n');
  calls.length = 0;

  await assert.rejects(applyUninstall({ ...preview.value, targetDirectory: outside }, options), {
    code: 'INVALID_TARGET',
  });

  assert.deepEqual(calls, []);
  assert.equal(await readFile(note, 'utf8'), 'keep project\n');
});

test('preserves a source that becomes shared during host uninstall', async (t) => {
  const { root, targetDirectory, manifestPath, options, calls } = await installFixture(t);
  const preview = await previewUninstall(options);
  assert.ok(preview.ok);
  const other = join(root, 'plugins', 'other');
  const sharedCatalog = JSON.stringify({
    name: 'praxis-local',
    plugins: [
      { name: 'praxis', source: { source: 'local', path: './plugins/praxis' } },
      { name: 'other', source: { source: 'local', path: './plugins/other' } },
    ],
  });
  calls.length = 0;

  await assert.rejects(
    applyUninstall(preview.value, {
      ...options,
      async runCodex(args) {
        const result = await options.runCodex(args);
        if (args[1] === 'remove') {
          await mkdir(other);
          await writeFile(join(other, 'notes.txt'), 'keep new plugin\n');
          await writeFile(manifestPath, sharedCatalog);
        }
        return result;
      },
    }),
    {
      code: 'SOURCE_CONFLICT',
      step: 'unregister-source',
      remaining: { deployment: 'previous', targetDirectory },
    },
  );

  assert.ok((await stat(targetDirectory)).isDirectory());
  assert.equal(await readFile(manifestPath, 'utf8'), sharedCatalog);
  assert.equal(await readFile(join(other, 'notes.txt'), 'utf8'), 'keep new plugin\n');
  assert.deepEqual(
    calls.filter((args) => args[2] !== 'list'),
    [REMOVE],
  );
});
