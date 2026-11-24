import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';

import { configPath, readConfigFile, replaceConfigFile } from '../../src/role-models/files.js';
import {
  createRoleModelOperations,
  describeFields,
  type RoleModelAdapter,
} from '../../src/role-models/operations.js';

const request = {
  changes: [{ role: 'review', seat: 'primary', model: 'provider/model' }],
  capabilities: [{ model: 'provider/model', source: 'session-tool' }],
};

async function fixture(t: TestContext, replace?: typeof replaceConfigFile) {
  const homeDirectory = await mkdtemp(join(tmpdir(), 'praxis-model-config-'));
  t.after(() => rm(homeDirectory, { recursive: true, force: true }));
  const native = { root: homeDirectory, segments: ['prototype-agent'] };
  const prefs = join(homeDirectory, '.local/share/praxis/role-models.json');
  const adapter: RoleModelAdapter = {
    roleName: (role) => `sample-${role}`,
    async inventory() {
      const model = await readConfigFile(native);
      return model === null
        ? []
        : [{ role: 'review', seat: 'primary', nativeRole: 'sample-review', model }];
    },
    async plan({ model }) {
      const before = await readConfigFile(native);
      return {
        target: native,
        before,
        after: model,
        fields: describeFields({ model: before ?? undefined }, { model: model ?? undefined }),
      };
    },
  };
  return {
    prefs,
    native,
    operations: createRoleModelOperations({
      homeDirectory,
      adapters: { sample: adapter },
      replace,
    }),
  };
}

test('previews read-only, then applies and persists one client without rewriting identical choices', async (t) => {
  const { prefs, native, operations } = await fixture(t);
  const preview = await operations.preview('sample', request);
  assert.equal(preview.status, 'preview');
  await assert.rejects(stat(prefs), { code: 'ENOENT' });
  assert.equal(await readConfigFile(native), null);

  assert.equal(
    (await operations.apply('sample', { ...request, digest: preview.digest })).status,
    'applied',
  );
  const stored = JSON.parse(await readFile(prefs, 'utf8'));
  assert.deepEqual(stored.clients.sample.review, [{ seat: 'primary', model: 'provider/model' }]);
  assert.equal(await readConfigFile(native), 'provider/model');
  assert.deepEqual((await operations.inspect('sample')).seats, [
    {
      role: 'review',
      seat: 'primary',
      nativeRole: 'sample-review',
      model: 'provider/model',
      state: 'matched',
    },
  ]);

  const before = [(await stat(prefs)).mtimeMs, (await stat(configPath(native))).mtimeMs];
  const unchanged = await operations.preview('sample', request);
  assert.equal(unchanged.status, 'unchanged');
  assert.equal(
    (await operations.apply('sample', { ...request, digest: unchanged.digest })).status,
    'unchanged',
  );
  assert.deepEqual([(await stat(prefs)).mtimeMs, (await stat(configPath(native))).mtimeMs], before);
});

test('rejects a stale confirmation and an unsupported adapter without overwriting existing files', async (t) => {
  const { prefs, native, operations } = await fixture(t);
  await assert.rejects(operations.preview('absent', request), /unsupported.*client/i);
  const preview = await operations.preview('sample', request);
  await writeFile(configPath(native), 'external edit');
  await assert.rejects(
    operations.apply('sample', { ...request, digest: preview.digest }),
    /preview/i,
  );
  assert.equal(await readConfigFile(native), 'external edit');
  await assert.rejects(stat(prefs), { code: 'ENOENT' });
});

test('rolls back completed native changes if the shared preference write fails', async (t) => {
  const { prefs, native, operations } = await fixture(t, async (target, before, after) => {
    if (configPath(target).endsWith('role-models.json')) throw new Error('write refused');
    await replaceConfigFile(target, before, after);
  });
  await writeFile(configPath(native), 'previous');
  const preview = await operations.preview('sample', request);
  await assert.rejects(
    operations.apply('sample', { ...request, digest: preview.digest }),
    /write refused/,
  );
  assert.equal(await readConfigFile(native), 'previous');
  await assert.rejects(stat(prefs), { code: 'ENOENT' });
});

test('preserves an external edit during a failed apply and accepts a freshly confirmed retry', async (t) => {
  let fail = true;
  const { prefs, native, operations } = await fixture(t, async (target, before, after) => {
    if (fail && configPath(target).endsWith('role-models.json')) {
      await writeFile(configPath(native), 'external edit during apply');
      throw new Error('write refused');
    }
    await replaceConfigFile(target, before, after);
  });
  const preview = await operations.preview('sample', request);
  await assert.rejects(
    operations.apply('sample', { ...request, digest: preview.digest }),
    /Incomplete configuration.*prototype-agent/,
  );
  assert.equal(await readConfigFile(native), 'external edit during apply');
  await assert.rejects(stat(prefs), { code: 'ENOENT' });

  fail = false;
  const retry = await operations.preview('sample', request);
  assert.notEqual(retry.digest, preview.digest);
  assert.equal(
    (await operations.apply('sample', { ...request, digest: retry.digest })).status,
    'applied',
  );
  assert.equal(await readConfigFile(native), 'provider/model');
});

test('keeps a different client and reports a native role that drifts from stored preferences', async (t) => {
  const { prefs, native, operations } = await fixture(t);
  await mkdir(join(prefs, '..'), { recursive: true });
  const unrelated = { review: [{ seat: 'primary', model: 'another-provider/model' }] };
  await writeFile(prefs, JSON.stringify({ version: 1, clients: { another: unrelated } }));
  const preview = await operations.preview('sample', request);
  await operations.apply('sample', { ...request, digest: preview.digest });
  assert.deepEqual(JSON.parse(await readFile(prefs, 'utf8')).clients.another, unrelated);
  await writeFile(configPath(native), 'externally-changed');
  const [{ state, nativeModel }] = (await operations.inspect('sample')).seats;
  assert.equal(state, 'drift');
  assert.equal(nativeModel, 'externally-changed');
});

test('clears a previously saved seat from disk without touching the other client', async (t) => {
  const { prefs, native, operations } = await fixture(t);
  await mkdir(join(prefs, '..'), { recursive: true });
  const another = { design: [{ seat: 'primary', model: 'another-provider/design' }] };
  await writeFile(prefs, JSON.stringify({ version: 1, clients: { another } }));
  await operations.apply('sample', {
    ...request,
    digest: (await operations.preview('sample', request)).digest,
  });

  const clear = {
    changes: [{ role: 'review', seat: 'primary', model: null }],
    capabilities: [],
  };
  await operations.apply('sample', {
    ...clear,
    digest: (await operations.preview('sample', clear)).digest,
  });
  assert.deepEqual(JSON.parse(await readFile(prefs, 'utf8')), { version: 1, clients: { another } });
  assert.equal(await readConfigFile(native), null);
});
