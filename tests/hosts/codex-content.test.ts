import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  codexPluginFiles,
  generateCodexPlugin,
  resolveCodexMarketplaceDirectory,
} from '../../src/hosts/codex.js';
import { selectResources } from '../../src/installation.js';

const packageDirectory = fileURLToPath(new URL('../../../', import.meta.url));

async function fixture(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'praxis-codex-content-'));
  t.after(() => rm(directory, { recursive: true, force: true }));

  const marketplaceDirectory = join(directory, 'marketplace');
  const pluginDirectory = join(marketplaceDirectory, 'plugins', 'praxis');
  const selected = selectResources({ client: 'codex' });
  assert.ok(selected.ok);

  return { directory, marketplaceDirectory, pluginDirectory, resources: selected.value.resources };
}

// The bundled documents use ATX headings and inline Markdown links.
function proseOutsideFences(markdown: string): string {
  const lines: string[] = [];
  let fence = '';
  for (const line of markdown.split('\n')) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker?.[1].startsWith(fence) && !marker[2].trim()) fence = '';
    } else if (marker) {
      fence = marker[1];
    } else {
      lines.push(line);
    }
  }
  return lines.join('\n');
}

function localLinks(prose: string): string[] {
  return [...prose.matchAll(/\]\(\s*(?:<([^>]+)>|([^\s)]+))/g)]
    .map(([, bracketed, plain]) => bracketed ?? plain)
    .filter((link) => !/^(?:https?:|mailto:)/i.test(link));
}

function headingIds(prose: string): Set<string> {
  const ids = new Set<string>();
  for (const [, heading] of prose.matchAll(/^ {0,3}#{1,6}[ \t]+(.+)$/gm)) {
    const base = heading
      .trim()
      .replace(/\s+#+$/, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '')
      .replaceAll(' ', '-');
    let id = base;
    for (let suffix = 1; ids.has(id); suffix++) id = `${base}-${suffix}`;
    ids.add(id);
  }
  return ids;
}

async function assertDocumentLinks(documents: string[]) {
  const links = new Map<string, string[]>();
  const headings = new Map<string, Set<string>>();
  for (const document of documents) {
    const prose = proseOutsideFences(await readFile(document, 'utf8'));
    links.set(document, localLinks(prose));
    headings.set(document, headingIds(prose));
  }

  for (const [document, references] of links) {
    for (const link of references) {
      const url = new URL(link, pathToFileURL(document));
      const target = headings.get(fileURLToPath(url));
      assert.ok(target, `${document}: ${link}`);
      if (url.hash) {
        assert.ok(target.has(decodeURIComponent(url.hash.slice(1))), `${document}: ${link}`);
      }
    }
  }
}

for (const sameDocument of [true, false]) {
  test(`detects a renamed heading in a ${sameDocument ? 'same-document' : 'cross-document'} link`, async (t) => {
    const { directory } = await fixture(t);
    const source = join(directory, 'source.md');
    const target = sameDocument ? source : join(directory, 'target.md');
    const link = `[See section](${sameDocument ? '' : 'target.md'}#git-%E7%BA%A6%E5%AE%9A-1)`;
    const documents = sameDocument ? [source] : [source, target];
    if (!sameDocument) await writeFile(source, link);
    const intro = sameDocument ? link : '';
    await writeFile(target, `${intro}\n\n## Git 约定\n\n## Git 约定\n`);
    await assertDocumentLinks(documents);

    await writeFile(target, `${intro}\n\n## Git 约定\n\n## 新标题\n\n~~~md\n## Git 约定\n~~~\n`);
    await assert.rejects(assertDocumentLinks(documents), /git-%E7%BA%A6%E5%AE%9A-1/);
  });
}

test('generates a complete Codex plugin with links between skills, workflows, and guidance', async (t) => {
  const { marketplaceDirectory, pluginDirectory, resources } = await fixture(t);

  await generateCodexPlugin(resources, marketplaceDirectory, packageDirectory);

  assert.ok(existsSync(pluginDirectory), '应生成 Codex 插件目录');
  const skills = [
    'debug',
    'develop',
    'investigate',
    'review',
    'setup-git',
    'setup-models',
    'setup-project',
    'verify',
  ];
  assert.deepEqual((await readdir(join(pluginDirectory, 'skills'))).sort(), skills);
  for (const entry of skills) {
    assert.deepEqual(await readdir(join(pluginDirectory, 'skills', entry)), ['SKILL.md']);
  }
  const guidanceDirectory = join(pluginDirectory, 'references', 'guidance');
  const guidance = [
    'README.md',
    'backend.md',
    'boundaries.md',
    'database.md',
    'design.md',
    'frontend.md',
    'implementation.md',
    'modules.md',
    'python.md',
    'react.md',
    'rust.md',
    'tdd.md',
    'typescript.md',
    'verification.md',
    'writing.md',
  ];
  assert.deepEqual((await readdir(guidanceDirectory)).sort(), guidance);

  const workflowDirectory = join(pluginDirectory, 'references', 'workflows');
  const workflows = [
    'README.md',
    'codex-models.md',
    'debug.md',
    'develop.md',
    'investigate.md',
    'multi-model.md',
    'orchestration.md',
    'review.md',
    'setup-git.md',
    'setup-models.md',
    'setup-project.md',
    'verify.md',
  ];
  assert.deepEqual((await readdir(workflowDirectory)).sort(), workflows);

  for (const entry of skills) {
    const skillFile = join(pluginDirectory, 'skills', entry, 'SKILL.md');
    const workflowFile = join(workflowDirectory, `${entry}.md`);
    const skillLinks = localLinks(await readFile(skillFile, 'utf8'));
    const workflowLinks = localLinks(await readFile(workflowFile, 'utf8'));
    assert.ok(skillLinks.includes(`../../references/workflows/${entry}.md`), entry);
    assert.ok(workflowLinks.includes(`../../skills/${entry}/SKILL.md`), entry);
    if (entry === 'setup-git') {
      const implementation = await readFile(join(guidanceDirectory, 'implementation.md'), 'utf8');
      assert.ok(localLinks(implementation).includes('../workflows/setup-git.md#读取生效模式'));
      assert.ok(workflowLinks.includes('../guidance/implementation.md#git-分支与提交'));
      continue;
    }
    if (entry === 'setup-project') {
      assert.ok(workflowLinks.includes('develop.md'), entry);
      continue;
    }
    if (entry === 'develop') {
      assert.ok(skillLinks.includes('../../references/workflows/setup-project.md'), entry);
      assert.ok(workflowLinks.includes('setup-project.md'), entry);
    }
    assert.ok(workflowLinks.includes('README.md#步骤状态与证据'), entry);
    if (entry === 'setup-models') {
      assert.ok(workflowLinks.includes('codex-models.md'), entry);
    } else {
      assert.ok(skillLinks.includes('../../references/guidance/README.md'), entry);
      assert.equal(workflowLinks.includes('orchestration.md'), entry !== 'verify', entry);
    }
  }
  const workflowIndex = localLinks(await readFile(join(workflowDirectory, 'README.md'), 'utf8'));
  assert.deepEqual(workflowIndex.toSorted(), workflows.slice(1));

  const documents = [
    ...skills.map((entry) => join(pluginDirectory, 'skills', entry, 'SKILL.md')),
    ...guidance.map((file) => join(guidanceDirectory, file)),
    ...workflows.map((file) => join(workflowDirectory, file)),
  ];
  assert.deepEqual(
    codexPluginFiles(resources).toSorted(),
    ['plugin.json', ...documents.map((file) => relative(pluginDirectory, file))].sort(),
  );

  await assertDocumentLinks(documents);
});

for (const link of ['missing.md', '../../../outside.md']) {
  test(`rejects an orchestration reference to ${link} before writing the plugin`, async (t) => {
    const { directory, marketplaceDirectory, resources } = await fixture(t);
    const packageFixture = join(directory, 'package');
    await mkdir(packageFixture);
    await cp(join(packageDirectory, 'content'), join(packageFixture, 'content'), {
      recursive: true,
    });
    await writeFile(join(packageFixture, 'package.json'), JSON.stringify({ version: '2.0.0' }));
    await writeFile(join(directory, 'outside.md'), '# Outside the package\n');
    await writeFile(
      join(packageFixture, 'content', 'workflows', 'orchestration.md'),
      `# Workflow\n\n[Broken reference](${link})\n`,
    );

    await assert.rejects(
      generateCodexPlugin(resources, marketplaceDirectory, packageFixture),
      (error: unknown) => {
        assert.ok(error instanceof Error && 'code' in error);
        assert.equal(error.code, 'INVALID_PLUGIN_REFERENCE');
        assert.ok(error.message.endsWith(`: ${link}`));
        return true;
      },
    );
    assert.equal(existsSync(marketplaceDirectory), false);
  });
}

test('writes an official Codex plugin manifest with the npm package version', async (t) => {
  const { directory, marketplaceDirectory, pluginDirectory, resources } = await fixture(t);
  const packageFixture = join(directory, 'package');
  await mkdir(packageFixture);
  await cp(join(packageDirectory, 'content'), join(packageFixture, 'content'), { recursive: true });
  await writeFile(
    join(packageFixture, 'package.json'),
    JSON.stringify({ name: 'praxis', version: '2.5.7' }),
  );

  await generateCodexPlugin(resources, marketplaceDirectory, packageFixture);

  const manifestPath = join(pluginDirectory, 'plugin.json');
  assert.ok(existsSync(manifestPath), '应生成插件根目录的 plugin.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  assert.equal(manifest.$schema, 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json');
  assert.equal(manifest.name, 'praxis');
  assert.equal(manifest.version, '2.5.7');
  assert.ok(typeof manifest.description === 'string' && manifest.description.length > 0);
});

test('writes a marketplace entry pointing to the plugin within its root', async (t) => {
  const { marketplaceDirectory, pluginDirectory, resources } = await fixture(t);

  await generateCodexPlugin(resources, marketplaceDirectory, packageDirectory);

  const marketplacePath = join(marketplaceDirectory, '.agents', 'plugins', 'marketplace.json');
  assert.ok(existsSync(marketplacePath), '应生成本地 marketplace.json');
  const marketplace = JSON.parse(await readFile(marketplacePath, 'utf8'));
  assert.deepEqual(marketplace, {
    name: 'praxis-local',
    plugins: [
      {
        name: 'praxis',
        source: { source: 'local', path: './plugins/praxis' },
        policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' },
        category: 'Developer Tools',
      },
    ],
  });
  assert.equal(resolve(marketplaceDirectory, marketplace.plugins[0].source.path), pluginDirectory);
});

test('resolves a stable marketplace location without creating directories', async (t) => {
  const { directory } = await fixture(t);

  assert.equal(
    resolveCodexMarketplaceDirectory(),
    join(homedir(), '.local/share/praxis/codex/marketplace'),
  );
  assert.equal(
    resolveCodexMarketplaceDirectory(directory),
    join(directory, '.local/share/praxis/codex/marketplace'),
  );
  assert.deepEqual(await readdir(directory), []);
});
