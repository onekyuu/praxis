import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import * as delivery from '../../src/hooks/delivery.js';
import { fixture, git } from './delivery-fixture.js';

test('scoped discovery includes nested new files and excludes outside paths', async (t) => {
  const root = await fixture(t, { 'src/a.js': 'old\n', 'outside.js': 'old\n' }, false);
  const baseline = await delivery.captureBaseline(root, { scope: ['src'] });
  assert.deepEqual(Object.keys(baseline.layers.worktree), ['src/a.js']);
  await writeFile(path.join(root, 'src/new.js'), 'new\n');
  await writeFile(path.join(root, 'outside.js'), 'other\n');
  const result = await delivery.reconcile(root, baseline);
  assert.deepEqual(
    result.unknown.map((item) => item.path),
    ['src/new.js'],
  );
});

test('ancestor symlinks cannot read outside and prototype-like filenames remain ordinary files', async (t) => {
  const { symlink } = await import('node:fs/promises');
  const root = await fixture(t, {}, false);
  const outside = await fixture(t, { 'secret.js': 'private\n' }, false);
  await symlink(outside, path.join(root, 'linked'));
  await writeFile(path.join(root, '__proto__'), 'source\n');
  const snapshot = await delivery.captureBaseline(root, {
    paths: ['linked/secret.js', '__proto__'],
  });
  assert.equal(snapshot.layers.worktree['linked/secret.js']!.content, undefined);
  assert.equal(snapshot.layers.worktree['linked/secret.js']!.unavailable, 'outside-workspace');
  assert.equal(Object.hasOwn(snapshot.layers.worktree, '__proto__'), true);
  assert.equal(snapshot.layers.worktree.__proto__!.content, 'source\n');
});

test('a shared read budget stops file content reads and write snapshots honor storage limits', async (t) => {
  const root = await fixture(t, { 'a.js': '12345678', 'b.js': 'abcdefgh' }, false);
  const snapshot = await delivery.captureBaseline(root, { maxReadBytes: 8 });
  assert.equal(snapshot.layers.worktree['a.js']!.content, '12345678');
  assert.equal(snapshot.layers.worktree['b.js']!.unavailable, 'read-limit');
  const token = await delivery.captureWrite(
    root,
    { callId: 'quota', actor: 'writer', paths: ['a.js'] },
    { maxSnapshotBytes: 0 },
  );
  assert.equal(token.before.layers.worktree['a.js']!.content, undefined);
  const observed = await delivery.observeWrite(root, token);
  assert.equal(observed.after.layers.worktree['a.js']!.content, undefined);
});

test('clean tracked files reuse worktree bytes without per-file Git subprocesses', async (t) => {
  const { chmod } = await import('node:fs/promises');
  const files = Object.fromEntries(
    Array.from({ length: 50 }, (_, i) => [`file-${i}.js`, `content ${i}\n`]),
  );
  const root = await fixture(t, files);
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'initial');
  const wrapper = await fixture(t, {}, false);
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  const log = path.join(wrapper, 'calls.log');
  await writeFile(
    path.join(wrapper, 'git'),
    `#!/bin/sh\nprintf '%s\\n' "$*" >> "$PRAXIS_GIT_CALL_LOG"\nexec '${realGit.replaceAll("'", "'\\''")}' "$@"\n`,
  );
  await chmod(path.join(wrapper, 'git'), 0o755);
  const previousPath = process.env.PATH;
  const previousLog = process.env.PRAXIS_GIT_CALL_LOG;
  try {
    process.env.PATH = `${wrapper}${path.delimiter}${previousPath}`;
    process.env.PRAXIS_GIT_CALL_LOG = log;
    const started = Date.now();
    const snapshot = await delivery.captureBaseline(root);
    const calls = (await readFile(log, 'utf8')).trim().split('\n');
    const blobCalls = calls.filter((call) => call.includes('cat-file'));
    t.diagnostic(
      `50 clean files: ${blobCalls.length} cat-file processes, ${calls.length} total Git processes, ${Date.now() - started} ms`,
    );
    assert.equal(Object.keys(snapshot.layers.head!).length, 50);
    assert.equal(blobCalls.length, 0);
  } finally {
    process.env.PATH = previousPath;
    if (previousLog === undefined) delete process.env.PRAXIS_GIT_CALL_LOG;
    else process.env.PRAXIS_GIT_CALL_LOG = previousLog;
  }
});

test('blob reuse charges each serialized copy and preserves raw-byte digests', async (t) => {
  const { createHash } = await import('node:crypto');
  const raw = Buffer.from([255, 254, 10]);
  const root = await fixture(t, { 'source.js': 'abcd', 'raw.js': raw });
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'initial');
  await writeFile(path.join(root, 'raw.js'), 'current\n');
  const snapshot = await delivery.captureBaseline(root, { maxSnapshotBytes: 12 });
  const retainedBytes = Object.values(snapshot.layers)
    .flatMap((layer) => Object.values(layer!))
    .reduce(
      (sum, record) =>
        sum + (record?.content === undefined ? 0 : Buffer.byteLength(record.content)),
      0,
    );
  assert.ok(retainedBytes <= 12);
  for (const layer of ['head', 'index']) {
    assert.equal(
      snapshot.layers[layer]!['raw.js']!.hash,
      createHash('sha256').update(raw).digest('hex'),
    );
    assert.equal(snapshot.layers[layer]!['raw.js']!.unavailable, 'invalid-utf8');
    assert.equal(snapshot.layers[layer]!['raw.js']!.content, undefined);
  }
});
