import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, stat, readdir, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import {
  transact as transaction,
  closeTask,
  type Session,
  type StoreOptions,
  type StoreIdentity,
  type Unavailable,
} from '../../src/hooks/store.js';

interface TestTask {
  id?: string;
  baseline?: string;
  value?: number | string;
  body?: string;
  closed?: boolean;
  closedAt?: number;
}

const transact = <R>(
  event: StoreIdentity,
  options: StoreOptions,
  callback: (session: Session<TestTask>) => R | Promise<R>,
) => transaction<TestTask, R>(event, options, callback);

function assertUnavailable(result: unknown): asserts result is Unavailable {
  assert.ok(result && typeof result === 'object' && 'status' in result);
  assert.equal(result.status, 'unavailable');
}

async function fixture(t: TestContext, overrides: StoreOptions = {}) {
  const stateDir = await mkdtemp(join(tmpdir(), 'praxis-store-'));
  t.after(() => rm(stateDir, { recursive: true, force: true }));
  return { stateDir, now: 1000, ...overrides };
}

const event = { workspace: '/business/project', session: 'main' };
const read = async (options: StoreOptions, identity = event) => {
  const result = await transact(identity, options, (session) => session);
  assert.ok('tasks' in result);
  return result;
};

test('commits callback mutations and isolates workspace and main session', async (t) => {
  const options = await fixture(t);
  assert.deepEqual(
    await transact(event, options, (session) => {
      session.active = 'root';
      session.tasks.root = { id: 'root', baseline: 'original' };
      return { status: 'registered' };
    }),
    { status: 'registered' },
  );
  assert.equal((await read(options)).tasks.root.baseline, 'original');
  assert.deepEqual(await read(options, { ...event, session: 'other' }), { tasks: {} });
  assert.deepEqual(await read(options, { ...event, workspace: '/other' }), { tasks: {} });
});

test('callback failure rolls back its whole mutation and returns no dispatch', async (t) => {
  const options = await fixture(t);
  await transact(event, options, (session) => {
    session.tasks.root = { value: 1 };
  });
  const result = await transact(event, options, (session) => {
    session.tasks.root.value = 2;
    throw new Error('interrupted callback');
  });
  assertUnavailable(result);
  assert.ok(result.gaps.length);
  assert.equal((await read(options)).tasks.root.value, 1);
});

function child(options: StoreOptions, body: string, identity = event) {
  return spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
    import { transact } from ${JSON.stringify(new URL('../../src/hooks/store.js', import.meta.url).href)};
    const result = await transact(${JSON.stringify(identity)}, ${JSON.stringify(options)}, async (session) => { ${body} });
    process.stdout.write(JSON.stringify(result));
  `,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
}

async function output(
  proc: ReturnType<typeof child>,
): Promise<{ status: string; value: number; gaps: string[] }> {
  let stdout = '',
    stderr = '';
  proc.stdout.on('data', (chunk) => {
    stdout += chunk;
  });
  proc.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  const [code] = await once(proc, 'close');
  assert.equal(code, 0, stderr);
  return JSON.parse(stdout);
}

test('independent processes serialize read-modify-write without losing increments', async (t) => {
  const options = await fixture(t);
  const results = await Promise.all(
    Array.from({ length: 8 }, () =>
      output(
        child(
          options,
          `
    const value = session.tasks.root?.value ?? 0;
    await new Promise(resolve => setTimeout(resolve, 20));
    session.tasks.root = { value: value + 1 };
    return { status: 'registered', value: value + 1 };
  `,
        ),
      ),
    ),
  );
  assert.ok(
    results.every((result) => result.status === 'registered'),
    JSON.stringify(results),
  );
  assert.deepEqual(
    results.map((result) => result.value).sort((a, b) => a - b),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  assert.equal((await read(options)).tasks.root.value, 8);
});

test('abrupt exit releases transaction lock and preserves last committed state', async (t) => {
  const options = await fixture(t);
  await transact(event, options, (session) => {
    session.tasks.root = { value: 1 };
  });
  const proc = child(
    options,
    `
    session.tasks.root.value = 99;
    process.stdout.write('locked');
    await new Promise(resolve => setTimeout(resolve, 10000));
  `,
  );
  await once(proc.stdout, 'data');
  proc.kill('SIGKILL');
  await once(proc, 'close');
  assert.equal((await read(options)).tasks.root.value, 1);
  assert.equal(
    await transact(event, options, (session) => {
      session.tasks.root.value = 2;
      return 'committed';
    }),
    'committed',
  );
});

test('task quota rejects oversized mutation without returning its dispatch result', async (t) => {
  const options = await fixture(t, { taskBytes: 100 });
  await transact(event, options, (session) => {
    session.tasks.root = { value: 1 };
  });
  const result = await transact(event, options, (session) => {
    session.tasks.root = { body: 'x'.repeat(101) };
    return { status: 'registered', dispatch: true };
  });
  assertUnavailable(result);
  assert.match(result.gaps.join(' '), /task.*quota/);
  assert.equal('dispatch' in result ? result.dispatch : undefined, undefined);
  assert.equal((await read(options)).tasks.root.value, 1);
});

test('concurrent sessions cannot each consume the same global free quota', async (t) => {
  const options = await fixture(t, { totalBytes: 1000 });
  const results = await Promise.all(
    ['first', 'second'].map((session) =>
      output(
        child(
          options,
          `
    session.tasks.root = { body: 'x'.repeat(600) };
    await new Promise(resolve => setTimeout(resolve, 20));
    return { status: 'registered' };
  `,
          { ...event, session },
        ),
      ),
    ),
  );
  assert.equal(results.filter((result) => result.status === 'registered').length, 1);
  assert.equal(results.filter((result) => result.status === 'unavailable').length, 1);
  const unavailable = results.find((result) => result.status === 'unavailable');
  assert.ok(unavailable);
  assert.match(unavailable.gaps.join(' '), /total.*quota/);
});

test('closing strips report and snapshot data but retains replay tombstone', async (t) => {
  const options = await fixture(t, { totalBytes: 1100 });
  await transact(event, options, (session) => {
    session.active = 'old';
    session.tasks.old = { body: 'x'.repeat(600) };
  });
  await transact(event, options, (session) => closeTask(session, 'old', options.now));
  assert.deepEqual(await read(options), {
    tasks: { old: { id: 'old', closed: true, closedAt: 1000 } },
  });
  const result = await transact(event, options, (session) => {
    session.tasks.next = { body: 'y'.repeat(600) };
    return 'stored';
  });
  assert.equal(result, 'stored');
  assert.equal((await read(options)).tasks.old.closed, true);
});

test('TTL reclaims abandoned tasks and closed IDs without reads renewing expiry', async (t) => {
  const options = await fixture(t, { ttlMs: 100 });
  await transact(event, options, (session) => {
    session.active = 'old';
    session.tasks.old = { body: 'abandoned snapshot' };
    session.tasks.done = { body: 'report' };
    closeTask(session, 'done', options.now);
  });
  assert.equal((await read({ ...options, now: 1099 })).tasks.old.body, 'abandoned snapshot');
  assert.deepEqual(await read({ ...options, now: 1100 }), { tasks: {} });
});

test('closing again does not renew tombstones or create a missing task', async (t) => {
  const options = await fixture(t, { ttlMs: 100 });
  await transact(event, options, (session) => {
    session.tasks.root = { body: 'report' };
    closeTask(session, 'root', 1000);
  });
  await transact(event, { ...options, now: 1099 }, (session) => {
    closeTask(session, 'root', 1099);
    closeTask(session, 'missing', 1099);
  });
  assert.deepEqual(await read({ ...options, now: 1100 }), { tasks: {} });
});

test('cleanup reclaims physical snapshot storage as well as logical quota', async (t) => {
  const options = await fixture(t);
  await transact(event, options, (session) => {
    session.tasks.root = { body: 'x'.repeat(256 * 1024) };
  });
  assert.ok((await stat(join(options.stateDir, 'tasks.sqlite'))).size > 256 * 1024);
  await transact(event, options, (session) => closeTask(session, 'root', options.now));
  assert.ok((await stat(join(options.stateDir, 'tasks.sqlite'))).size < 64 * 1024);
});

test('rejects state paths inside business workspace including symlink aliases before writing', async (t) => {
  const options = await fixture(t);
  const workspace = join(options.stateDir, 'business');
  await mkdir(workspace);
  const alias = join(options.stateDir, 'alias');
  await symlink(workspace, alias);
  for (const stateDir of [join(workspace, '.state'), join(alias, '.state')]) {
    let called = false;
    const result = await transact({ ...event, workspace }, { ...options, stateDir }, () => {
      called = true;
    });
    assertUnavailable(result);
    assert.equal(called, false);
    assert.deepEqual(await readdir(workspace), []);
  }
});

test('missing identity and unreadable state fail closed without entering callback', async (t) => {
  const options = await fixture(t);
  let called = false;
  const callback = () => {
    called = true;
    return { dispatch: true };
  };
  assertUnavailable(await transact({ workspace: '/x' }, options, callback));
  assert.equal(called, false);
  await writeFile(join(options.stateDir, 'tasks.sqlite'), 'not a database');
  assertUnavailable(await transact(event, options, callback));
  assert.equal(called, false);
});

test('oversized database is rejected before callback or unbounded reading', async (t) => {
  const options = await fixture(t, { totalBytes: 1000 });
  await writeFile(join(options.stateDir, 'tasks.sqlite'), Buffer.alloc(100000));
  let called = false;
  const result = await transact(event, options, () => {
    called = true;
  });
  assertUnavailable(result);
  assert.match(result.gaps.join(' '), /bound/);
  assert.equal(called, false);
});

test('busy store returns unavailable within a bounded wait without entering callback', async (t) => {
  const options = await fixture(t);
  const proc = child(
    options,
    `
    process.stdout.write('locked');
    await new Promise(resolve => setTimeout(resolve, 10000));
    return {};
  `,
  );
  t.after(() => proc.kill('SIGKILL'));
  await once(proc.stdout, 'data');
  let called = false;
  const start = Date.now();
  const result = await transact(event, options, () => {
    called = true;
  });
  assertUnavailable(result);
  assert.equal(called, false);
  assert.ok(Date.now() - start < 3500);
  proc.kill('SIGKILL');
  await once(proc, 'close');
});

test('valid JSON with a corrupt state shape cannot acknowledge a lost dispatch', async (t) => {
  const options = await fixture(t);
  await transact(event, options, () => {});
  for (const data of [
    '[]',
    '{"key":{"session":{"tasks":{"root":{}}},"updated":{}}}',
    '{"key":{"session":{"tasks":[]},"updated":{}}}',
  ]) {
    const db = new DatabaseSync(join(options.stateDir, 'tasks.sqlite'));
    db.prepare('UPDATE state SET data = ? WHERE id = 1').run(data);
    db.close();
    let called = false;
    const result = await transact(event, options, (session) => {
      called = true;
      session.tasks.root = { value: 'dispatch' };
      return { status: 'registered' };
    });
    assertUnavailable(result);
    assert.equal(called, false);
  }
});
