import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import { createCodexRoleModelAdapter } from '../../src/hosts/codex-role-models.js';

const supported = [{ model: 'session-model', effort: 'high', source: 'session-tool' }] as const;
const review = { role: 'review', seat: 'primary', model: 'session-model', effort: 'high' } as const;

async function fixture(t: TestContext) {
  const home = await mkdtemp(join(tmpdir(), 'praxis-codex-roles-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  return {
    home,
    adapter: createCodexRoleModelAdapter(home),
    agents: join(home, '.codex', 'agents'),
  };
}

function roleFile(name: string): string {
  return `name = '${name}'\ndescription = 'User role'\ndeveloper_instructions = 'Follow the assigned task.'\n`;
}

test('previews the first native role in the explicit Codex home without writing', async (t) => {
  const { home } = await fixture(t);
  const codexHome = join(home, 'custom-codex');
  const adapter = createCodexRoleModelAdapter(home, codexHome);

  const edit = await adapter.plan(review, undefined, supported);

  assert.ok(edit);
  assert.deepEqual(edit.target, {
    root: home,
    segments: ['custom-codex', 'agents', 'praxis-review.toml'],
  });
  assert.equal(edit.before, null);
  assert.match(edit.after ?? '', /^name = "praxis-review"\n/);
  assert.match(edit.after ?? '', /^description = ".+"$/m);
  assert.match(edit.after ?? '', /^developer_instructions = ".+"$/m);
  assert.match(edit.after ?? '', /^model = "session-model"$/m);
  assert.match(edit.after ?? '', /^model_reasoning_effort = "high"$/m);
  assert.deepEqual(await readdir(home), []);
});

test('preserves all unrelated TOML, indentation, line endings, and comments in preview', async (t) => {
  const { adapter, agents } = await fixture(t);
  const before = [
    '# User role — 草稿',
    "name = 'praxis-review'",
    "description = 'Review changes'",
    'developer_instructions = """',
    'model = "example" # leave this string unchanged',
    '"""',
    '  "model" = \'old\' # pinned before project migration',
    '',
    '# This comment describes the features table.',
    '[features]',
    'shell_tool = false',
    '',
    '[mcp_servers.demo]',
    'args = ["", "# raw"]',
  ].join('\r\n');
  await mkdir(agents, { recursive: true });
  await writeFile(join(agents, 'praxis-review.toml'), before);

  const edit = await adapter.plan(review, undefined, supported);

  assert.ok(edit);
  assert.equal(edit.before, before);
  assert.equal(
    edit.after,
    before.replace(
      "'old' # pinned before project migration\r\n",
      '"session-model" # pinned before project migration\r\nmodel_reasoning_effort = "high"\r\n',
    ),
  );
});

test('lists independent native seats with primary and alternate first', async (t) => {
  const { adapter, agents } = await fixture(t);
  await mkdir(agents, { recursive: true });
  for (const name of [
    'praxis-review-advisor',
    'praxis-review-alternate',
    'praxis-review',
    'worker',
  ]) {
    await writeFile(join(agents, `${name}.toml`), `${roleFile(name)}model = '${name}-model'\n`);
  }

  const seats = await adapter.inventory();

  assert.deepEqual(
    seats.map(({ role, seat, nativeRole, model }) => [role, seat, nativeRole, model]),
    [
      ['review', 'primary', 'praxis-review', 'praxis-review-model'],
      ['review', 'alternate', 'praxis-review-alternate', 'praxis-review-alternate-model'],
      ['review', 'advisor', 'praxis-review-advisor', 'praxis-review-advisor-model'],
    ],
  );
  const edit = await adapter.plan({ ...review, seat: 'advisor' }, undefined, supported);
  assert.ok(edit);
  assert.equal(edit.target.segments.at(-1), 'praxis-review-advisor.toml');
});

test('fails preview when a differently named native file already defines the role', async (t) => {
  const { adapter, agents } = await fixture(t);
  const nested = join(agents, 'team');
  await mkdir(nested, { recursive: true });
  await writeFile(join(nested, 'my-reviewer.toml'), roleFile('praxis-review'));

  await assert.rejects(
    adapter.plan(review, undefined, supported),
    /my-reviewer\.toml.*praxis-review/u,
  );
  assert.deepEqual(await readdir(agents), ['team']);
});

test('rejects a legacy user config declaration that shadows the target role', async (t) => {
  const { home, adapter, agents } = await fixture(t);
  await mkdir(agents, { recursive: true });
  await writeFile(
    join(home, '.codex', 'config.toml'),
    '[agents."praxis-review"]\ndescription = "Existing role"\n',
  );

  await assert.rejects(adapter.plan(review, undefined, supported), /config\.toml.*praxis-review/u);
});

test('does not use an existing role file as evidence that a model or effort is available', async (t) => {
  const { adapter, agents } = await fixture(t);
  await mkdir(agents, { recursive: true });
  const path = join(agents, 'praxis-review.toml');
  const before = `${roleFile('praxis-review')}model = 'session-model'\nmodel_reasoning_effort = 'high'\n`;
  await writeFile(path, before);

  await assert.rejects(
    adapter.plan(review, undefined, []),
    /session evidence.*praxis-review.*session-model/u,
  );
  await assert.rejects(
    adapter.plan(review, undefined, [
      { model: 'session-model', effort: 'low', source: 'session-run' },
    ]),
    /session evidence.*high/u,
  );
  assert.equal(await readFile(path, 'utf8'), before);
});

test('rejects malformed TOML or a different role identity in the target file', async (t) => {
  const { adapter, agents } = await fixture(t);
  await mkdir(agents, { recursive: true });
  const path = join(agents, 'praxis-review.toml');

  for (const [before, expected] of [
    [roleFile('different-role'), /name does not match praxis-review/u],
    [`${roleFile('praxis-review')}model = 'old'\n"model" = 'duplicate'\n`, /praxis-review\.toml/u],
    [`${roleFile('praxis-review')}model.value = 'old'\n`, /role field: model/u],
    [
      `${roleFile('praxis-review')}model_reasoning_effort = 3\n`,
      /role field: model_reasoning_effort/u,
    ],
  ] as const) {
    await writeFile(path, before);
    await assert.rejects(adapter.plan(review, undefined, supported), expected);
    assert.equal(await readFile(path, 'utf8'), before);
  }
});

test('rejects a link at the target path and a seat that escapes the agents directory', async (t) => {
  const { adapter, agents, home } = await fixture(t);
  await mkdir(agents, { recursive: true });
  const outside = join(home, 'outside.toml');
  const before = roleFile('praxis-review');
  await writeFile(outside, before);
  await symlink(outside, join(agents, 'praxis-review.toml'), 'file');

  await assert.rejects(adapter.plan(review, undefined, supported), /Unsafe configuration file/u);
  await assert.rejects(
    adapter.plan({ ...review, seat: '../outside' }, undefined, supported),
    /Invalid role model change/u,
  );
  await assert.rejects(
    adapter.plan({ ...review, role: 'implement', seat: 'alternate' }, undefined, supported),
    /Invalid role model change/u,
  );
  assert.equal(await readFile(outside, 'utf8'), before);
});

test('rejects a symbolic link above an external CODEX_HOME and keeps the target untouched', async (t) => {
  const { home } = await fixture(t);
  const parent = await mkdtemp(join(tmpdir(), 'praxis-codex-external-'));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const host = join(parent, 'real', 'codex');
  await mkdir(join(host, 'agents'), { recursive: true });
  await symlink(join(parent, 'real'), join(parent, 'linked'), 'dir');
  const adapter = createCodexRoleModelAdapter(home, join(parent, 'linked', 'codex'));

  await assert.rejects(
    adapter.plan(review, undefined, supported),
    /Unsafe configuration directory/u,
  );
  assert.deepEqual(await readdir(join(host, 'agents')), []);
});

test('restores the host defaults for managed fields and preserves inline comments and other seats', async (t) => {
  const { adapter, agents } = await fixture(t);
  await mkdir(agents, { recursive: true });
  const alternate = join(agents, 'praxis-review-alternate.toml');
  await writeFile(alternate, `${roleFile('praxis-review-alternate')}model = 'other-model'\n`);
  const base = roleFile('praxis-review');
  const before = `${base}model = 'session-model'  # user note\nmodel_reasoning_effort = 'high'\n\n[features]\nshell_tool = false\n`;
  await writeFile(join(agents, 'praxis-review.toml'), before);
  const clear = { role: 'review', seat: 'primary', model: null } as const;

  const edit = await adapter.plan(
    clear,
    { seat: 'primary', model: 'session-model', effort: 'high' },
    [],
  );

  assert.equal(edit?.before, before);
  assert.equal(edit.after, `${base}  # user note\n\n[features]\nshell_tool = false\n`);
  assert.match(await readFile(alternate, 'utf8'), /other-model/u);
  assert.equal(await adapter.plan(clear, undefined, []), null);
});

test('an omitted effort preserves a user value when the effective combination has session evidence', async (t) => {
  const { adapter, agents } = await fixture(t);
  await mkdir(agents, { recursive: true });
  const before = `${roleFile('praxis-review')}model = 'session-model'\nmodel_reasoning_effort = 'high'\n`;
  await writeFile(join(agents, 'praxis-review.toml'), before);
  const withoutEffort = { role: 'review', seat: 'primary', model: 'session-model' } as const;

  await assert.rejects(
    adapter.plan(withoutEffort, undefined, [{ model: 'session-model', source: 'session-tool' }]),
    /session evidence.*high/u,
  );
  const edit = await adapter.plan(withoutEffort, undefined, supported);

  assert.equal(edit?.before, before);
  assert.equal(edit.after, before);
});

test('clearing a missing projection cannot silently leave a competing native role', async (t) => {
  const { adapter, agents } = await fixture(t);
  await mkdir(agents, { recursive: true });
  await writeFile(join(agents, 'renamed.toml'), roleFile('praxis-review'));

  await assert.rejects(
    adapter.plan(
      { role: 'review', seat: 'primary', model: null },
      { seat: 'primary', model: 'old' },
      [],
    ),
    /renamed\.toml.*praxis-review/u,
  );
});
