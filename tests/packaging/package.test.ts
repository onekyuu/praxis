import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { seedRoleModelFiles, setupCli, startCli } from '../cli/codex-fixture.js';

const REPOSITORY = fileURLToPath(new URL('../../../', import.meta.url));
const execFileAsync = promisify(execFile);

async function packFixture(t: TestContext, prepare?: (source: string) => Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), 'praxis-package-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const source = join(directory, 'source');
  const output = join(directory, 'output');
  await mkdir(source);
  await mkdir(output);
  for (const path of [
    'package.json',
    'tsconfig.json',
    '.gitignore',
    'README.md',
    'LICENSE',
    'src',
    'content',
    'tests',
  ]) {
    await cp(join(REPOSITORY, path), join(source, path), { recursive: true });
  }
  await symlink(join(REPOSITORY, 'node_modules'), join(source, 'node_modules'), 'dir');
  await mkdir(join(source, '.test-dist'));
  await writeFile(join(source, '.test-dist', 'test-output.js'), 'export {};\n');
  await prepare?.(source);

  await execFileAsync(
    'npm',
    ['pack', source, '--pack-destination', output, '--cache', join(directory, 'npm-cache')],
    { cwd: directory, timeout: 20_000 },
  );
  const tarballs = await readdir(output);
  assert.equal(tarballs.length, 1);
  assert.match(tarballs[0], /\.tgz$/);
  const archive = join(output, tarballs[0]);
  const { stdout } = await execFileAsync('tar', ['-tzf', archive], { timeout: 5_000 });
  return { archive, entries: stdout.trimEnd().split('\n') };
}

async function readArchiveFile(archive: string, path: string): Promise<string> {
  const { stdout } = await execFileAsync('tar', ['-xOzf', archive, path], { timeout: 5_000 });
  return stdout;
}

test('excludes test sources and compiled tests from the npm tarball', async (t) => {
  const { entries } = await packFixture(t);
  const testFiles = entries.filter((path) => /^package\/(?:tests|\.test-dist)\//.test(path));

  assert.deepEqual(testFiles, []);
});

test('builds and includes a Node ESM CLI entry when packing from a clean source directory', async (t) => {
  const { archive, entries } = await packFixture(t);
  const manifest: unknown = JSON.parse(await readArchiveFile(archive, 'package/package.json'));
  assert.ok(typeof manifest === 'object' && manifest !== null);
  assert.ok('type' in manifest);
  assert.equal(manifest.type, 'module');
  assert.ok('bin' in manifest && typeof manifest.bin === 'object' && manifest.bin !== null);
  assert.ok('praxis' in manifest.bin && typeof manifest.bin.praxis === 'string');
  const entry = manifest.bin.praxis.replace(/^\.\//, '');

  assert.equal(entry, 'dist/index.js');
  assert.ok(
    entries.includes(`package/${entry}`),
    'The configured CLI entry is missing from the tarball.',
  );
  assert.ok(entries.includes('package/dist/cli.js'));
  assert.match(await readArchiveFile(archive, `package/${entry}`), /^#!\/usr\/bin\/env node\r?\n/);
  assert.ok(
    'engines' in manifest && typeof manifest.engines === 'object' && manifest.engines !== null,
  );
  assert.ok('node' in manifest.engines);
  assert.equal(manifest.engines.node, '>=24.0.0');
});

test('packs the scoped package for the public npm registry at the repository version', async (t) => {
  const { archive } = await packFixture(t);
  const manifest = JSON.parse(await readArchiveFile(archive, 'package/package.json'));
  const source = JSON.parse(await readFile(join(REPOSITORY, 'package.json'), 'utf8'));
  assert.equal(manifest.name, '@onekyuu/praxis');
  assert.equal(manifest.version, source.version);
  assert.match(manifest.description, /\S/u, 'Set a description to prevent fallback to README.md');
  assert.doesNotMatch(manifest.description, /<[^>]+>/u, 'Package description must be plain text');
  assert.equal(manifest.repository.url, 'https://github.com/onekyuu/praxis.git');
  assert.equal(manifest.publishConfig.registry, 'https://registry.npmjs.org');
  assert.equal(manifest.publishConfig.access, 'public');
});

test('generates both clients with bundled Skills, workflows and guidance from the same npm tarball', async (t) => {
  const { archive, entries } = await packFixture(t);
  const expected = [
    'assets/icon.png',
    'hosts/claude-code/README.md',
    'hosts/claude-code/skills/setup-models/SKILL.md',
    'skills/debug/SKILL.md',
    'skills/develop/SKILL.md',
    'skills/investigate/SKILL.md',
    'skills/review/SKILL.md',
    'skills/setup-git/SKILL.md',
    'skills/setup-models/SKILL.md',
    'skills/setup-project/SKILL.md',
    'skills/verify/SKILL.md',
    'workflows/README.md',
    'workflows/claude-code-models.md',
    'workflows/codex-models.md',
    'workflows/debug.md',
    'workflows/develop.md',
    'workflows/investigate.md',
    'workflows/multi-model.md',
    'workflows/orchestration.md',
    'workflows/review.md',
    'workflows/setup-git.md',
    'workflows/setup-models.md',
    'workflows/setup-project.md',
    'workflows/verify.md',
    'guidance/README.md',
    'guidance/backend.md',
    'guidance/boundaries.md',
    'guidance/database.md',
    'guidance/design.md',
    'guidance/frontend.md',
    'guidance/implementation.md',
    'guidance/modules.md',
    'guidance/python.md',
    'guidance/react.md',
    'guidance/rust.md',
    'guidance/tdd.md',
    'guidance/typescript.md',
    'guidance/verification.md',
    'guidance/writing.md',
  ];

  assert.deepEqual(
    entries.filter((path) => path.startsWith('package/content/')).sort(),
    expected.map((path) => `package/content/${path}`).sort(),
  );

  const unpacked = await mkdtemp(join(dirname(archive), 'unpacked-'));
  await execFileAsync('tar', ['-xzf', archive, '-C', unpacked], { timeout: 5_000 });
  const packageDirectory = join(unpacked, 'package');
  const claudeMarketplace = join(unpacked, 'claude-marketplace');
  await execFileAsync(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      `
    import { selectResources } from './package/dist/catalog.js';
    import { generateClaudeCodePlugin } from './package/dist/hosts/claude-code.js';
    const selected = selectResources({ client: 'claude-code' });
    if (!selected.ok) throw new Error(selected.error.message);
    await generateClaudeCodePlugin(selected.value.resources, 'claude-marketplace', 'package');
  `,
    ],
    { cwd: unpacked },
  );

  await symlink(join(REPOSITORY, 'node_modules'), join(packageDirectory, 'node_modules'), 'dir');
  const fixture = await setupCli(t, 'praxis');
  const assertRoleModelFilesUnchanged = await seedRoleModelFiles(fixture.home);
  const installation = startCli(
    { ...fixture, entry: join(packageDirectory, 'dist', 'index.js') },
    ['install', '--client', 'codex', '--yes', '--lang', 'en'],
    {},
  );
  installation.child.stdin?.end();
  const { stdout, stderr } = await installation;
  assert.match(stdout, /^Workflows: .*orchestration\.md/m);
  assert.match(stdout, /Installation complete/);
  assert.equal(stderr, '');
  assert.deepEqual((await readdir(join(fixture.target, 'skills'))).sort(), [
    'debug',
    'develop',
    'investigate',
    'review',
    'setup-git',
    'setup-models',
    'setup-project',
    'verify',
  ]);
  const workflows = join(fixture.target, 'references', 'workflows');
  assert.match(
    await readFile(join(fixture.target, 'skills', 'review', 'SKILL.md'), 'utf8'),
    /\]\(\.\.\/\.\.\/references\/workflows\/review\.md\)/,
  );
  assert.match(await readFile(join(workflows, 'review.md'), 'utf8'), /\]\(orchestration\.md\)/);
  assert.match(
    await readFile(join(fixture.target, 'skills', 'setup-models', 'SKILL.md'), 'utf8'),
    /\]\(\.\.\/\.\.\/references\/workflows\/setup-models\.md\)/,
  );
  const setupWorkflow = await readArchiveFile(archive, 'package/content/workflows/setup-models.md');
  assert.equal(
    await readFile(join(workflows, 'setup-models.md'), 'utf8'),
    setupWorkflow
      .replaceAll('--client <client>', '--client codex')
      .replace('](../skills/setup-models/SKILL.md)', '](../../skills/setup-models/SKILL.md)'),
  );
  for (const file of ['codex-models.md', 'multi-model.md', 'orchestration.md']) {
    assert.equal(
      await readFile(join(workflows, file), 'utf8'),
      (await readArchiveFile(archive, `package/content/workflows/${file}`)).replaceAll(
        '--client <client>',
        '--client codex',
      ),
      file,
    );
  }
  await assertRoleModelFilesUnchanged();

  const catalog = JSON.parse(
    await readFile(join(claudeMarketplace, '.claude-plugin/marketplace.json'), 'utf8'),
  );
  assert.equal(catalog.name, 'praxis');
  const codexCatalog = JSON.parse(
    await readFile(join(fixture.marketplace, '.agents/plugins/marketplace.json'), 'utf8'),
  );
  assert.equal(codexCatalog.name, 'praxis');
  const plugin = join(claudeMarketplace, catalog.plugins[0].source);
  const codexManifest = JSON.parse(await readFile(join(fixture.target, 'plugin.json'), 'utf8'));
  const claudeManifest = JSON.parse(
    await readFile(join(plugin, '.claude-plugin/plugin.json'), 'utf8'),
  );
  const presentation = codexManifest.extensions['com.openai'].interface;
  const icon = await readFile(join(REPOSITORY, 'content/assets/icon.png'));
  for (const [root, path] of [
    [fixture.target, presentation.composerIcon],
    [fixture.target, presentation.logo],
    [plugin, claudeManifest.icon],
  ]) {
    assert.equal(path, './assets/icon.png');
    assert.deepEqual(await readFile(join(root, path)), icon);
  }
  const readme = await readFile(join(plugin, 'README.md'), 'utf8');
  assert.match(readme, /Claude Code/);
  assert.match(readme, /\/praxis:review/);
  assert.deepEqual(
    await readFile(join(plugin, 'LICENSE')),
    await readFile(join(REPOSITORY, 'LICENSE')),
  );
  assert.deepEqual(
    (await readdir(join(plugin, 'skills'))).sort(),
    (await readdir(join(fixture.target, 'skills'))).sort(),
  );
  assert.match(await readFile(join(plugin, 'skills/setup-models/SKILL.md'), 'utf8'), /Claude Code/);
  assert.match(
    await readFile(join(plugin, 'references/workflows/claude-code-models.md'), 'utf8'),
    /2\.1\.332/,
  );
});

test('leaves out unlisted files and obsolete build output', async (t) => {
  const { entries } = await packFixture(t, async (source) => {
    await mkdir(join(source, 'dist'));
    await writeFile(join(source, 'dist', 'obsolete.js'), 'export {};\n');
    await writeFile(join(source, 'notes.txt'), 'Not part of the release.\n');
    const runDirectory = join(source, 'experiments', 'runs', 'local');
    await mkdir(runDirectory, { recursive: true });
    await writeFile(join(runDirectory, 'session-events.jsonl'), '{}\n');
    const planningDirectory = join(source, 'openspec', 'changes', 'local');
    await mkdir(planningDirectory, { recursive: true });
    await writeFile(join(planningDirectory, 'tasks.md'), '# Local planning\n');
    const evidenceDirectory = join(planningDirectory, 'evidence');
    await mkdir(evidenceDirectory);
    await writeFile(join(evidenceDirectory, 'session.log'), 'Local verification results.\n');
  });

  const unexpected = entries.filter(
    (path) =>
      !/^package\/(README\.md|LICENSE|package\.json)$/.test(path) &&
      !/^package\/dist\/.+\.js$/.test(path) &&
      !path.startsWith('package/content/'),
  );
  assert.deepEqual(unexpected, []);
  assert.ok(!entries.includes('package/dist/obsolete.js'));
});
