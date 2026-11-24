import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('../../src/index.js', import.meta.url));

test('exposes read-only inspect and a confirmed JSON preview/apply through the CLI', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'praxis-model-cli-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const config = join(home, '.local/share/praxis/role-models.json');
  const role = join(home, 'custom-codex/agents/praxis-review.toml');
  const args = (action: string, input?: unknown) =>
    spawnSync(process.execPath, [entry, 'role-models', action, '--client', 'codex'], {
      env: {
        ...process.env,
        HOME: home,
        USERPROFILE: home,
        CODEX_HOME: join(home, 'custom-codex'),
      },
      input: input === undefined ? undefined : JSON.stringify(input),
      encoding: 'utf8',
    });
  const inspect = args('inspect');
  assert.equal(inspect.status, 0, inspect.stderr);
  assert.deepEqual(JSON.parse(inspect.stdout).seats, []);
  const request = {
    changes: [{ role: 'review', seat: 'primary', model: 'model-a', effort: 'low' }],
    capabilities: [{ model: 'model-a', effort: 'low', source: 'session-tool' }],
  };
  const preview = args('preview', request);
  assert.equal(preview.status, 0, preview.stderr);
  const { digest, files } = JSON.parse(preview.stdout);
  assert.equal(files.length, 2);
  await assert.rejects(stat(config), { code: 'ENOENT' });
  await assert.rejects(stat(role), { code: 'ENOENT' });
  const applyWithoutConfirmation = args('apply', request);
  assert.equal(applyWithoutConfirmation.status, 1);
  await assert.rejects(stat(role), { code: 'ENOENT' });
  const applied = args('apply', { ...request, digest });
  assert.equal(applied.status, 0, applied.stderr);
  assert.equal(JSON.parse(applied.stdout).status, 'applied');
  assert.match(await readFile(role, 'utf8'), /^model = "model-a"$/mu);
  assert.equal(JSON.parse(args('inspect').stdout).seats[0].state, 'matched');
});

test('previews only the changed fields and excludes unrelated Codex role settings from its output', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'praxis-model-cli-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const agents = join(home, '.codex', 'agents');
  await mkdir(agents, { recursive: true });
  const role = join(agents, 'praxis-review.toml');
  await writeFile(
    role,
    'name = "praxis-review"\ndescription = "Reviewer"\ndeveloper_instructions = "Read only"\nmodel = "previous"\n[mcp_servers.fixture.env]\nFIXTURE_KEY = "not-for-preview"\n',
  );
  const preview = spawnSync(
    process.execPath,
    [entry, 'role-models', 'preview', '--client', 'codex'],
    {
      env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: join(home, '.codex') },
      input: JSON.stringify({
        changes: [{ role: 'review', seat: 'primary', model: 'model-a' }],
        capabilities: [{ model: 'model-a', source: 'session-tool' }],
      }),
      encoding: 'utf8',
    },
  );
  assert.equal(preview.status, 0, preview.stderr);
  assert.doesNotMatch(preview.stdout, /not-for-preview/);
  assert.deepEqual(JSON.parse(preview.stdout).files[0], {
    path: role,
    operation: 'update',
    fields: [{ name: 'model', before: 'previous', after: 'model-a' }],
  });
});
