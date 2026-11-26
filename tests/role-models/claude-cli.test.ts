import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createClaudeRoleModelAdapter } from '../../src/hosts/claude-role-models.js';
import { configPath, replaceConfigFile } from '../../src/role-models/files.js';
import { createRoleModelOperations } from '../../src/role-models/operations.js';

const entry = fileURLToPath(new URL('../../src/index.js', import.meta.url));

async function fixture(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), 'praxis-claude-roles-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const cwd = join(home, 'project');
  await mkdir(cwd);
  const configDirectory = join(home, 'custom-claude');
  const preferences = join(home, '.local/share/praxis/role-models.json');
  const roleFile = (name: string) => join(configDirectory, 'agents', name + '.md');
  function call(action: string, input?: unknown, env: NodeJS.ProcessEnv = {}) {
    return spawnSync(process.execPath, [entry, 'role-models', action, '--client', 'claude-code'], {
      cwd,
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        CLAUDE_CONFIG_DIR: configDirectory,
        CODEX_HOME: 'invalid-unselected-path',
        CLAUDE_CODE_SUBAGENT_MODEL: 'haiku',
        CLAUDE_CODE_SUBAGENT_MODEL_FORCE: '0',
        CLAUDE_CODE_EFFORT_LEVEL: '',
        ...env,
      },
      input: input === undefined ? undefined : JSON.stringify(input),
      encoding: 'utf8',
    });
  }
  return { home, preferences, roleFile, call, cwd, configDirectory };
}

test('Claude CLI previews native seats and applies only the Claude preferences in the confirmed order', async (t) => {
  const { call, preferences, roleFile } = await fixture(t);
  const codex = { review: [{ seat: 'primary', model: 'existing' }] };
  await mkdir(dirname(preferences), { recursive: true });
  const original = JSON.stringify({ version: 1, clients: { codex } });
  await writeFile(preferences, original);
  const changes = [
    { role: 'implement', seat: 'primary', model: 'sonnet' },
    { role: 'investigate', seat: 'primary', model: 'haiku' },
    { role: 'design', seat: 'alternate', model: 'opus' },
    { role: 'design', seat: 'primary', model: 'sonnet' },
    { role: 'review', seat: 'primary', model: 'opus', effort: 'high' },
    { role: 'review', seat: 'alternate', model: 'sonnet' },
  ];
  const capabilities = changes.map(({ model, effort }) => ({
    model,
    effort,
    source: 'session-tool',
  }));
  const request = { changes, capabilities };
  const planned = call('preview', request);
  assert.equal(planned.status, 0, planned.stderr);
  const { digest, files } = JSON.parse(planned.stdout);
  assert.ok(files.some((file: { path: string }) => file.path === roleFile('praxis-review')));
  await assert.rejects(stat(roleFile('praxis-review')), { code: 'ENOENT' });
  assert.equal(await readFile(preferences, 'utf8'), original);
  const applied = call('apply', { ...request, digest });
  assert.equal(applied.status, 0, applied.stderr);
  const inspected = call('inspect');
  assert.equal(inspected.status, 0, inspected.stderr);
  assert.deepEqual(
    JSON.parse(inspected.stdout).seats.map(
      ({
        role,
        seat,
        model,
        state,
      }: {
        role: string;
        seat: string;
        model: string;
        state: string;
      }) => [role, seat, model, state],
    ),
    changes.map(({ role, seat, model }) => [role, seat, model, 'matched']),
  );
  assert.deepEqual(JSON.parse(await readFile(preferences, 'utf8')).clients.codex, codex);
  assert.match(await readFile(roleFile('praxis-review'), 'utf8'), /effort:.*high/);
});

test('a forced model or effort superseding a confirmed Claude choice blocks apply before either write', async (t) => {
  const { call, preferences, roleFile } = await fixture(t);
  const choice = { model: 'opus', effort: 'high' };
  const request = {
    changes: [{ role: 'review', seat: 'primary', ...choice }],
    capabilities: [{ ...choice, source: 'session-tool' }],
  };
  const planned = call('preview', request);
  assert.equal(planned.status, 0, planned.stderr);
  const { digest } = JSON.parse(planned.stdout);
  for (const [env, reason] of [
    [{ CLAUDE_CODE_SUBAGENT_MODEL_FORCE: 'YES' }, /CLAUDE_CODE_SUBAGENT_MODEL_FORCE/],
    [
      { CLAUDE_CODE_SUBAGENT_MODEL_FORCE: '1', CLAUDE_CODE_SUBAGENT_MODEL: '' },
      /CLAUDE_CODE_SUBAGENT_MODEL_FORCE/,
    ],
    [{ CLAUDE_CODE_EFFORT_LEVEL: 'low' }, /CLAUDE_CODE_EFFORT_LEVEL/],
  ] as const) {
    const blocked = call('apply', { ...request, digest }, env);
    assert.equal(blocked.status, 1);
    assert.match(blocked.stderr, reason);
    assert.match(blocked.stderr, /praxis-review/);
    await assert.rejects(stat(roleFile('praxis-review')), { code: 'ENOENT' });
    await assert.rejects(stat(preferences), { code: 'ENOENT' });
  }
  const compatible = call(
    'apply',
    { ...request, digest },
    {
      CLAUDE_CODE_SUBAGENT_MODEL: 'opus',
      CLAUDE_CODE_SUBAGENT_MODEL_FORCE: '1',
      CLAUDE_CODE_EFFORT_LEVEL: 'high',
    },
  );
  assert.equal(compatible.status, 0, compatible.stderr);
});

test('Claude inspect identifies the active native directory even before any roles exist', async (t) => {
  const { call, configDirectory } = await fixture(t);
  const result = call('inspect');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).agentsDirectory, join(configDirectory, 'agents'));
  await assert.rejects(stat(configDirectory), { code: 'ENOENT' });
});

test('a newly disclosed session role blocks a previously confirmed edit to the same native role', async (t) => {
  const { call, roleFile, preferences } = await fixture(t);
  const request = {
    changes: [{ role: 'review', seat: 'primary', model: 'sonnet' }],
    capabilities: [{ model: 'sonnet', source: 'session-run' }],
  };
  const preview = call('preview', request);
  assert.equal(preview.status, 0, preview.stderr);
  const apply = call('apply', {
    ...request,
    digest: JSON.parse(preview.stdout).digest,
    session: { roleNames: ['praxis-review'] },
  });
  assert.equal(apply.status, 1);
  assert.match(apply.stderr, /praxis-review/);
  await assert.rejects(stat(roleFile('praxis-review')), { code: 'ENOENT' });
  await assert.rejects(stat(preferences), { code: 'ENOENT' });
});

test('Claude clear preserves manual Markdown, rejects a stale confirmation and repeats without writes', async (t) => {
  const { call, preferences, roleFile } = await fixture(t);
  const path = roleFile('praxis-review');
  await mkdir(dirname(path), { recursive: true });
  const source =
    '---\nname: praxis-review\ndescription: Review\ntools: Read, Grep\ncolor: blue\n---\nManual instructions.\n';
  await writeFile(path, source);
  const request = {
    changes: [{ role: 'review', seat: 'primary', model: 'opus', effort: 'high' }],
    capabilities: [{ model: 'opus', effort: 'high', source: 'session-run' }],
  };
  const preview = call('preview', request);
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(await readFile(path, 'utf8'), source);
  const revised = source.replace('blue', 'green');
  await writeFile(path, revised);
  const stale = call('apply', { ...request, digest: JSON.parse(preview.stdout).digest });
  assert.equal(stale.status, 1);
  assert.equal(await readFile(path, 'utf8'), revised);
  await assert.rejects(stat(preferences), { code: 'ENOENT' });

  function confirm(input: unknown) {
    const planned = call('preview', input);
    assert.equal(planned.status, 0, planned.stderr);
    const { digest } = JSON.parse(planned.stdout);
    const applied = call('apply', { ...(input as object), digest });
    assert.equal(applied.status, 0, applied.stderr);
    return JSON.parse(applied.stdout).status;
  }
  assert.equal(confirm(request), 'applied');
  const before = await Promise.all([stat(path), stat(preferences)]);
  assert.equal(confirm(request), 'unchanged');
  assert.deepEqual(
    (await Promise.all([stat(path), stat(preferences)])).map((f) => [f.ino, f.mtimeMs]),
    before.map((f) => [f.ino, f.mtimeMs]),
  );
  assert.equal(
    confirm({ changes: [{ role: 'review', seat: 'primary', model: null }], capabilities: [] }),
    'applied',
  );
  assert.equal(await readFile(path, 'utf8'), revised);
  assert.deepEqual(JSON.parse(await readFile(preferences, 'utf8')).clients, {});
});

test('an interrupted Claude batch restores earlier seats and can be retried from the actual files', async (t) => {
  const { home, preferences, roleFile, cwd, configDirectory } = await fixture(t);
  let fail = true;
  const adapter = createClaudeRoleModelAdapter(home, {
    projectDirectory: cwd,
    configDirectory,
    env: {},
  });
  const operations = createRoleModelOperations({
    homeDirectory: home,
    adapters: { 'claude-code': adapter },
    async replace(target, before, after) {
      if (fail && configPath(target) === roleFile('praxis-review-alternate'))
        throw new Error('write interrupted');
      await replaceConfigFile(target, before, after);
    },
  });
  const request = {
    changes: [
      { role: 'review', seat: 'primary', model: 'sonnet' },
      { role: 'review', seat: 'alternate', model: 'opus' },
    ],
    capabilities: [
      { model: 'sonnet', source: 'session-tool' },
      { model: 'opus', source: 'session-run' },
    ],
  };
  const client = 'claude-code';
  const planned = await operations.preview(client, request);
  await assert.rejects(
    operations.apply(client, { ...request, digest: planned.digest }),
    /write interrupted/,
  );
  for (const path of [
    preferences,
    roleFile('praxis-review'),
    roleFile('praxis-review-alternate'),
  ]) {
    await assert.rejects(stat(path), { code: 'ENOENT' });
  }
  fail = false;
  const retry = await operations.preview(client, request);
  assert.equal(
    (await operations.apply(client, { ...request, digest: retry.digest })).status,
    'applied',
  );
  assert.deepEqual(
    (await operations.inspect(client)).seats.map((s) => s.state),
    ['matched', 'matched'],
  );
});

test('Claude discovery treats the user agents directory reached through a home alias as one source', async (t) => {
  const { home, call } = await fixture(t);
  const aliasParent = await mkdtemp(join(tmpdir(), 'praxis-home-alias-'));
  t.after(() => rm(aliasParent, { recursive: true, force: true }));
  const homeAlias = join(aliasParent, 'user');
  await symlink(home, homeAlias, 'junction');
  const agents = join(home, '.claude', 'agents');
  await mkdir(agents, { recursive: true });
  await writeFile(
    join(agents, 'praxis-review.md'),
    '---\nname: praxis-review\ndescription: Review\ntools: Read, Grep, Glob\n---\nReview.\n',
  );
  const result = call('inspect', undefined, {
    HOME: homeAlias,
    USERPROFILE: homeAlias,
    CLAUDE_CONFIG_DIR: '',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).seats[0].nativeRole, 'praxis-review');
});

test('a Claude confirmation cannot discard the additional project whose roles were previewed', async (t) => {
  const { home, call, preferences, roleFile } = await fixture(t);
  const project = join(home, 'extra');
  await mkdir(project);
  const selection = {
    changes: [{ role: 'review', seat: 'primary', model: 'opus' }],
    capabilities: [{ model: 'opus', source: 'session-tool' }],
  };
  const request = { ...selection, session: { additionalDirectories: [project] } };
  const preview = call('preview', request);
  assert.equal(preview.status, 0, preview.stderr);
  const digest = JSON.parse(preview.stdout).digest;
  const agents = join(project, '.claude', 'agents');
  await mkdir(agents, { recursive: true });
  await writeFile(
    join(agents, 'custom.md'),
    '---\nname: praxis-review\ndescription: Project review\n---\nReview.\n',
  );
  const shadowed = call('apply', { ...request, digest });
  assert.equal(shadowed.status, 1);
  assert.match(shadowed.stderr, /custom\.md/);
  const dropped = call('apply', { ...selection, digest });
  assert.equal(dropped.status, 1);
  assert.match(dropped.stderr, /preview/i);
  await assert.rejects(stat(preferences), { code: 'ENOENT' });
  await assert.rejects(stat(roleFile('praxis-review')), { code: 'ENOENT' });
});
