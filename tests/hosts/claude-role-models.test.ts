import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import {
  createClaudeRoleModelAdapter,
  type ClaudeRoleModelOptions,
} from '../../src/hosts/claude-role-models.js';

const supported = [{ model: 'sonnet', effort: 'high', source: 'session-tool' }] as const;
const review = { role: 'review', seat: 'primary', model: 'sonnet', effort: 'high' } as const;
async function fixture(t: TestContext, options: ClaudeRoleModelOptions = {}) {
  const home = await mkdtemp(join(tmpdir(), 'praxis-claude-roles-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  return {
    home,
    agents: join(home, '.claude', 'agents'),
    adapter: createClaudeRoleModelAdapter(home, {
      env: {},
      managedDirectory: join(home, 'managed'),
      ...options,
    }),
  };
}
function roleFile(name: string, fields = ''): string {
  return `---\nname: ${name}\ndescription: User role\ntools: Read, Glob, Grep\n${fields}---\nUser instructions.\n`;
}
async function put(path: string, content: string) {
  const { dirname } = await import('node:path');
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

test('previews native Markdown at the effective config root without creating files', async (t) => {
  const { home } = await fixture(t);
  const adapter = createClaudeRoleModelAdapter(home, {
    env: { CLAUDE_CONFIG_DIR: join(home, 'custom') },
    managedDirectory: join(home, 'managed'),
  });
  const edit = await adapter.plan(review, undefined, supported);
  assert.ok(edit);
  assert.deepEqual(edit.target, { root: home, segments: ['custom', 'agents', 'praxis-review.md'] });
  assert.equal(edit.before, null);
  assert.match(edit.after ?? '', /name: ["']?praxis-review/u);
  assert.match(edit.after ?? '', /model: ["']?sonnet/u);
  assert.match(edit.after ?? '', /effort: ["']?high/u);
  assert.deepEqual(await readdir(home), []);
});

test('inventories ordered independent seats and ignores unrelated definitions', async (t) => {
  const { adapter, agents } = await fixture(t);
  for (const name of [
    'praxis-review-advisor',
    'praxis-review-alternate',
    'praxis-review',
    'praxis-design',
    'worker',
  ])
    await put(join(agents, `${name}.md`), roleFile(name, 'model: sonnet\neffort: high\n'));
  assert.deepEqual(
    (await adapter.inventory()).map(({ role, seat, model, effort }) => [role, seat, model, effort]),
    [
      ['design', 'primary', 'sonnet', 'high'],
      ['review', 'primary', 'sonnet', 'high'],
      ['review', 'alternate', 'sonnet', 'high'],
      ['review', 'advisor', 'sonnet', 'high'],
    ],
  );
});

test('rejects recursive user duplicate names during inventory and preview', async (t) => {
  const { adapter, agents } = await fixture(t);
  await put(join(agents, 'nested', 'renamed.md'), roleFile('praxis-review'));
  await assert.rejects(adapter.plan(review, undefined, supported), /renamed\.md.*praxis-review/u);
  await assert.rejects(adapter.inventory(), /renamed\.md.*praxis-review/u);
});

test('rejects ancestor project and nested managed roles with matching names', async (t) => {
  const { home } = await fixture(t);
  const project = join(home, 'project');
  const cwd = join(project, 'src');
  await mkdir(cwd, { recursive: true });
  await mkdir(join(project, '.git'));
  for (const scope of ['project', 'managed'] as const) {
    const path =
      scope === 'project'
        ? join(project, '.claude', 'agents', 'nested', 'local.md')
        : join(home, 'managed', '.claude', 'agents', 'admin.md');
    await put(path, roleFile('praxis-review'));
    const adapter = createClaudeRoleModelAdapter(home, {
      env: {},
      projectDirectory: cwd,
      managedDirectory: join(home, 'managed'),
    });
    await assert.rejects(
      adapter.plan(review, undefined, supported),
      /(?:local|admin)\.md.*praxis-review/u,
    );
    await rm(path);
  }
});

test('stops project scope traversal at the git root', async (t) => {
  const { home } = await fixture(t);
  const project = join(home, 'project');
  await mkdir(join(project, '.git'), { recursive: true });
  await put(join(home, '.claude', 'agents', 'praxis-review.md'), roleFile('praxis-review'));
  const adapter = createClaudeRoleModelAdapter(home, {
    env: {},
    projectDirectory: project,
    managedDirectory: join(home, 'managed'),
  });
  assert.ok(await adapter.plan(review, undefined, supported));
});

test('rejects verified session and added-directory role shadows', async (t) => {
  const { home } = await fixture(t);
  const options = { env: {}, managedDirectory: join(home, 'managed') };
  const session = createClaudeRoleModelAdapter(home, {
    ...options,
    sessionRoleNames: ['praxis-review'],
  });
  await assert.rejects(session.plan(review, undefined, supported), /session.*praxis-review/u);
  await put(join(home, 'extra', '.claude', 'agents', 'extra.md'), roleFile('praxis-review'));
  const extra = createClaudeRoleModelAdapter(home, {
    ...options,
    additionalDirectories: [join(home, 'extra')],
  });
  await assert.rejects(extra.plan(review, undefined, supported), /extra\.md.*praxis-review/u);
});

test('validates canonical identities, malformed content and effective session capabilities', async (t) => {
  const { adapter, agents } = await fixture(t);
  const path = join(agents, 'praxis-review.md');
  for (const before of [
    roleFile('different-role'),
    roleFile('praxis-review', 'model: [sonnet]\n'),
  ]) {
    await put(path, before);
    await assert.rejects(adapter.plan(review, undefined, supported), /praxis-review/u);
    assert.equal(await readFile(path, 'utf8'), before);
  }
  await put(path, roleFile('praxis-review', 'model: sonnet\neffort: high\n'));
  await assert.rejects(adapter.plan(review, undefined, []), /session evidence/u);
  await assert.rejects(
    adapter.plan({ ...review, effort: undefined }, undefined, [
      { model: 'sonnet', source: 'session-run' },
    ]),
    /high/u,
  );
  const edit = await adapter.plan({ ...review, effort: undefined }, undefined, supported);
  assert.equal(edit?.after, edit?.before);
});

test('clears only previously managed fields and keeps body, permissions and other seats', async (t) => {
  const { adapter, agents } = await fixture(t);
  const before = roleFile(
    'praxis-review',
    'model: sonnet\neffort: high\npermissionMode: default\n',
  );
  await put(join(agents, 'praxis-review.md'), before);
  const alternate = roleFile('praxis-review-alternate', 'model: opus\n');
  await put(join(agents, 'praxis-review-alternate.md'), alternate);
  const clear = { role: 'review', seat: 'primary', model: null } as const;
  const edit = await adapter.plan(clear, { seat: 'primary', model: 'sonnet', effort: 'high' }, []);
  assert.equal(edit?.after, roleFile('praxis-review', 'permissionMode: default\n'));
  assert.equal(await readFile(join(agents, 'praxis-review-alternate.md'), 'utf8'), alternate);
  assert.equal(await adapter.plan(clear, undefined, []), null);
});

test('rejects symlink targets, recursive symlinks, invalid config roots and seat traversal', async (t) => {
  const { adapter, agents, home } = await fixture(t);
  await mkdir(agents, { recursive: true });
  const outside = join(home, 'outside.md');
  await writeFile(outside, roleFile('praxis-review'));
  await symlink(outside, join(agents, 'praxis-review.md'));
  await assert.rejects(adapter.plan(review, undefined, supported), /Unsafe/u);
  await rm(join(agents, 'praxis-review.md'));
  await symlink(home, join(agents, 'nested'));
  await assert.rejects(adapter.plan(review, undefined, supported), /Unsafe/u);
  for (const configDirectory of ['relative', `${home}/../escape`])
    assert.throws(
      () => createClaudeRoleModelAdapter(home, { configDirectory }),
      /CLAUDE_CONFIG_DIR/u,
    );
  await assert.rejects(
    adapter.plan({ ...review, seat: '../escape' }, undefined, supported),
    /Invalid role model change/u,
  );
  await assert.rejects(
    adapter.plan({ ...review, role: 'implement', seat: 'alternate' }, undefined, supported),
    /Invalid role model change/u,
  );
});

test('rejects symlink ancestors outside the home and retains external files', async (t) => {
  const { home } = await fixture(t);
  const outside = await mkdtemp(join(tmpdir(), 'praxis-claude-outside-'));
  t.after(() => rm(outside, { recursive: true, force: true }));
  await mkdir(join(outside, 'real', 'claude', 'agents'), { recursive: true });
  await symlink(join(outside, 'real'), join(outside, 'linked'));
  const adapter = createClaudeRoleModelAdapter(home, {
    configDirectory: join(outside, 'linked', 'claude'),
    env: {},
  });
  await assert.rejects(
    adapter.plan(review, undefined, supported),
    /Unsafe configuration directory/u,
  );
  assert.deepEqual(await readdir(join(outside, 'real', 'claude', 'agents')), []);
});

test('detects valid shadow names even when their YAML is not editable by Praxis', async (t) => {
  const { home } = await fixture(t);
  const project = join(home, 'project');
  await mkdir(join(project, '.git'), { recursive: true });
  const path = join(project, '.claude', 'agents', 'shadow.md');
  const adapter = createClaudeRoleModelAdapter(home, {
    projectDirectory: project,
    env: {},
    managedDirectory: join(home, 'managed'),
  });
  for (const before of [
    '---\n{name: praxis-review, description: Review, model: sonnet}\n---\nReview.\n',
    '---\nname: praxis-review\ndescription: &description Review\nmodel: sonnet\n---\nReview.\n',
  ]) {
    await put(path, before);
    await assert.rejects(adapter.plan(review, undefined, supported), /shadow\.md.*praxis-review/u);
    assert.equal(await readFile(path, 'utf8'), before);
  }
});

test('new-file preview declares instructions and granted tools before confirmation', async (t) => {
  const { adapter } = await fixture(t);
  const edit = await adapter.plan({ ...review, role: 'implement' }, undefined, supported);
  assert.ok(edit);
  const fields = Object.fromEntries(edit.fields.map(({ name, after }) => [name, after]));
  assert.equal(fields.name, 'praxis-implement');
  assert.equal(fields.tools, 'Read, Glob, Grep, Write, Edit, Bash');
  assert.equal(fields.permissionMode, 'default');
  assert.equal(typeof fields.description, 'string');
  assert.equal(typeof fields.instructions, 'string');
  assert.match(fields.instructions as string, /Implement/u);
});

test('ignores documentation without frontmatter during recursive discovery', async (t) => {
  const { adapter, agents } = await fixture(t);
  await put(
    join(agents, 'README.md'),
    '# My agents\n\nInstructions for maintaining these definitions.\n',
  );
  assert.deepEqual(await adapter.inventory(), []);
  assert.ok(await adapter.plan(review, undefined, supported));
});
