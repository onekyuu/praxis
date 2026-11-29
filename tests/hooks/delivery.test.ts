import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import test, { type TestContext } from 'node:test';
import * as delivery from '../../src/hooks/delivery.js';

function git(root: string, ...args: string[]) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
}
async function fixture(
  t: TestContext,
  files: Record<string, string | Buffer> = {},
  gitRepo = true,
) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'praxis-delivery-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  if (gitRepo) {
    git(root, 'init', '-q');
    git(root, 'config', 'user.email', 'test@example.invalid');
    git(root, 'config', 'user.name', 'Delivery Test');
  }
  for (const [name, value] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(root, name)), { recursive: true });
    await writeFile(path.join(root, name), value);
  }
  return root;
}
async function edit(
  root: string,
  name: string,
  before: string,
  after: string,
  options: delivery.WriteInput = {},
) {
  const token = await delivery.captureWrite(root, {
    callId: 'call-1',
    actor: 'writer',
    paths: [name],
    edits: [{ path: name, before, after }],
    ...options,
  });
  const content = await readFile(path.join(root, name), 'utf8');
  await writeFile(
    path.join(root, name),
    content.replace(before, () => after),
  );
  return delivery.observeWrite(root, token);
}

test('preexisting untracked 200 lines attributes only the two changed lines', async (t) => {
  const body = Array.from({ length: 200 }, (_, i) => `line ${i}\n`).join('');
  const root = await fixture(t, { 'source.js': body });
  const baseline = await delivery.captureBaseline(root);
  const write = await edit(root, 'source.js', 'line 99\nline 100\n', 'changed 99\nchanged 100\n');
  const result = await delivery.reconcile(root, baseline, [write]);
  assert.equal(result.fragments.length, 1);
  assert.equal(result.fragments[0].before, 'line 99\nline 100\n');
  assert.equal(result.fragments[0].after, 'changed 99\nchanged 100\n');
  assert.equal(result.fragments[0].newStart, 100);
  assert.deepEqual(result.unknown, []);
});

test('partial staging keeps distinct index and worktree delivery versions', async (t) => {
  const root = await fixture(t, { 'source.js': 'old A\nseparator\nold B\n' });
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'initial');
  const baseline = await delivery.captureBaseline(root);
  const a = await edit(root, 'source.js', 'old A\n', 'new A\n');
  git(root, 'add', 'source.js');
  const b = await edit(root, 'source.js', 'old B\n', 'new B\n', { callId: 'call-2' });
  const result = await delivery.reconcile(root, baseline, [a, b]);
  assert.equal(result.fragments.length, 3);
  assert.equal(new Set(result.fragments.map((fragment) => fragment.version)).size, 2);
  assert.equal(result.fragments.filter((fragment) => fragment.layers.includes('index')).length, 1);
  assert.deepEqual(result.unknown, []);
});

test('clean commit counts the same delivery once across head index and worktree', async (t) => {
  const root = await fixture(t, { 'source.js': 'old\n' });
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'initial');
  const baseline = await delivery.captureBaseline(root);
  const write = await edit(root, 'source.js', 'old\n', 'new\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'delivery');
  assert.equal(git(root, 'status', '--porcelain'), '');
  const result = await delivery.reconcile(root, baseline, [write]);
  assert.equal(result.fragments.length, 1);
  assert.deepEqual(result.fragments[0].layers.sort(), ['head', 'index', 'worktree']);
});

test('fully reverted delivery closes its previous fragment', async (t) => {
  const root = await fixture(t, { 'source.js': 'old\n' });
  const baseline = await delivery.captureBaseline(root);
  const write = await edit(root, 'source.js', 'old\n', 'new\n');
  const first = await delivery.reconcile(root, baseline, [write]);
  await writeFile(path.join(root, 'source.js'), 'old\n');
  const result = await delivery.reconcile(root, baseline, [write], {
    previousFragments: first.fragments,
  });
  assert.equal(result.fragments.length, 0);
  assert.deepEqual(result.unknown, []);
  assert.deepEqual(
    result.reverted,
    first.fragments.map((fragment) => fragment.id),
  );
});

test('digest-only baseline recovers only paired tool evidence and leaves the rest unknown', async (t) => {
  const root = await fixture(t, { 'source.js': 'old\n', 'other.js': 'user old\n' });
  const baseline = await delivery.captureBaseline(root, { maxSnapshotBytes: 0 });
  assert.equal(baseline.layers.worktree['source.js']!.content, undefined);
  const write = await edit(root, 'source.js', 'old\n', 'new\n');
  await writeFile(path.join(root, 'other.js'), 'user new\n');
  const result = await delivery.reconcile(root, baseline, [write]);
  assert.equal(result.fragments.length, 1);
  assert.equal(result.fragments[0].path, 'source.js');
  assert.deepEqual(
    result.unknown.map((item) => item.path),
    ['other.js'],
  );
});

test('concurrent user edits stay unknown even inside the same tool snapshot window', async (t) => {
  const root = await fixture(t, { 'source.js': 'old A\nseparator\nold B\n' });
  const baseline = await delivery.captureBaseline(root);
  const token = await delivery.captureWrite(root, {
    callId: 'call',
    actor: 'writer',
    paths: ['source.js'],
    edits: [{ path: 'source.js', before: 'old A\n', after: 'new A\n' }],
  });
  await writeFile(path.join(root, 'source.js'), 'new A\nseparator\nuser B\n');
  const write = await delivery.observeWrite(root, token);
  const result = await delivery.reconcile(root, baseline, [write]);
  assert.deepEqual(
    result.fragments.map((fragment) => fragment.after),
    ['new A\n'],
  );
  assert.deepEqual(
    result.unknown.map((fragment) => fragment.after),
    ['user B\n'],
  );
});

test('failed and missing callbacks still reconcile actual paired payload effects', async (t) => {
  for (const callback of ['failed', 'missing']) {
    const root = await fixture(t, { 'source.js': 'old\n' }, false);
    const baseline = await delivery.captureBaseline(root);
    const token = await delivery.captureWrite(root, {
      callId: callback,
      executionObserved: true,
      actor: 'writer',
      actionId: 'fix-1',
      paths: ['source.js'],
      edits: [{ path: 'source.js', before: 'old\n', after: 'new\n' }],
    });
    await writeFile(path.join(root, 'source.js'), 'new\n');
    const write =
      callback === 'failed' ? await delivery.observeWrite(root, token, { success: false }) : token;
    const result = await delivery.reconcile(root, baseline, [write]);
    assert.equal(result.fragments.length, 1);
    assert.equal(result.fragments[0].actionId, 'fix-1');
  }
});

test('unrecorded writes and path-only tool events cannot establish attribution', async (t) => {
  const root = await fixture(t, { 'source.js': 'old\n' }, false);
  const baseline = await delivery.captureBaseline(root);
  const token = await delivery.captureWrite(root, {
    callId: 'call',
    actor: 'writer',
    paths: ['source.js'],
  });
  await writeFile(path.join(root, 'source.js'), 'new\n');
  for (const writes of [[], [await delivery.observeWrite(root, token)]]) {
    const result = await delivery.reconcile(root, baseline, writes);
    assert.equal(result.fragments.length, 0);
    assert.equal(result.unknown[0].reason, 'unattributed');
  }
});

test('verified delete and rename effects retain their delivered paths', async (t) => {
  const root = await fixture(t, { 'old.js': 'move me\n', 'delete.js': 'delete me\n' });
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'initial');
  const baseline = await delivery.captureBaseline(root);
  const token = await delivery.captureWrite(root, {
    callId: 'rename',
    actor: 'writer',
    paths: ['old.js', 'new.js', 'delete.js'],
    edits: [
      { path: 'old.js', before: 'move me\n', after: '' },
      { path: 'new.js', before: '', after: 'move me\n' },
      { path: 'delete.js', before: 'delete me\n', after: '' },
    ],
  });
  await rm(path.join(root, 'old.js'));
  await rm(path.join(root, 'delete.js'));
  await writeFile(path.join(root, 'new.js'), 'move me\n');
  const write = await delivery.observeWrite(root, token);
  const result = await delivery.reconcile(root, baseline, [write]);
  assert.equal(result.fragments.length, 2);
  assert.equal(result.fragments.find((fragment) => fragment.path === 'new.js')!.oldPath, 'old.js');
  assert.equal(
    result.fragments.find((fragment) => fragment.path === 'delete.js')!.change,
    'deleted',
  );
});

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

test('read-only comparison pins requested staged bytes rather than repaired worktree bytes', async (t) => {
  const root = await fixture(t, { 'source.js': 'original\n' });
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'initial');
  await writeFile(path.join(root, 'source.js'), 'staged bad\n');
  git(root, 'add', '.');
  await writeFile(path.join(root, 'source.js'), 'worktree good\n');
  const statusBefore = git(root, 'status', '--porcelain');
  const comparison = await delivery.captureComparison(root, { base: 'HEAD', target: 'index' });
  assert.equal(comparison.fragments.length, 1);
  assert.equal(comparison.fragments[0].after, 'staged bad\n');
  await writeFile(path.join(root, 'source.js'), 'new unrelated worktree\n');
  const report = await delivery.reconcileComparison(root, comparison);
  assert.equal(report.fragments[0].after, 'staged bad\n');
  assert.deepEqual(report.invalidated, []);
  assert.equal(git(root, 'status', '--porcelain'), statusBefore);
});

test('current-delivery review reports changed and newly introduced fragments without replacing its frozen target', async (t) => {
  const root = await fixture(t, { 'source.js': 'original\n' });
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'initial');
  await writeFile(path.join(root, 'source.js'), 'reviewed\n');
  const comparison = await delivery.captureComparison(root, {
    base: 'HEAD',
    target: 'worktree',
    currentDelivery: true,
  });
  await writeFile(path.join(root, 'source.js'), 'changed during review\n');
  await writeFile(path.join(root, 'new.js'), 'introduced\n');
  const report = await delivery.reconcileComparison(root, comparison);
  assert.deepEqual(
    report.invalidated,
    comparison.fragments.map((fragment) => fragment.id),
  );
  assert.deepEqual(report.added.map((fragment) => fragment.path).sort(), ['new.js', 'source.js']);
  assert.equal(report.fragments[0].after, 'reviewed\n');
});

test('coverage versions survive line moves but invalidate when a declared caller contract changes', async (t) => {
  const root = await fixture(
    t,
    { 'source.js': 'unchanged\nseparator\nold\n', 'caller.js': 'returns false\n' },
    false,
  );
  const baseline = await delivery.captureBaseline(root, {
    scope: ['source.js'],
    dependencies: { 'source.js': ['caller.js'] },
  });
  const write = await edit(root, 'source.js', 'old\n', 'new\n');
  const first = await delivery.reconcile(root, baseline, [write]);
  assert.equal(typeof first.fragments[0].coverageVersion, 'string');
  await writeFile(path.join(root, 'source.js'), 'prefix\nunchanged\nseparator\nnew\n');
  const moved = await delivery.reconcile(root, baseline, [write]);
  assert.equal(moved.fragments[0].coverageVersion, first.fragments[0].coverageVersion);
  assert.notEqual(moved.fragments[0].fileVersion, first.fragments[0].fileVersion);
  await writeFile(path.join(root, 'caller.js'), 'rejects promise\n');
  const changed = await delivery.reconcile(root, baseline, [write]);
  assert.notEqual(changed.fragments[0].coverageVersion, moved.fragments[0].coverageVersion);
  assert.equal(changed.fragments[0].fileVersion, moved.fragments[0].fileVersion);
});

test('sequential edits compose the net delivery and retain the correction action', async (t) => {
  const root = await fixture(t, { 'source.js': 'old\n' });
  const baseline = await delivery.captureBaseline(root);
  const initial = await edit(root, 'source.js', 'old\n', 'bad\n');
  const correction = await edit(root, 'source.js', 'bad\n', 'fixed\n', {
    callId: 'fix-call',
    actionId: 'fix-action',
  });
  const result = await delivery.reconcile(root, baseline, [initial, correction]);
  assert.equal(result.fragments.length, 1);
  assert.equal(result.fragments[0].before, 'old\n');
  assert.equal(result.fragments[0].after, 'fixed\n');
  assert.equal(result.fragments[0].actionId, 'fix-action');
});

test('pretool intent alone cannot claim another writer effect or a contradicted post image', async (t) => {
  const root = await fixture(t, { 'source.js': 'old\n' }, false);
  const baseline = await delivery.captureBaseline(root);
  const token = await delivery.captureWrite(root, {
    callId: 'intent',
    actor: 'writer',
    paths: ['source.js'],
    edits: [{ path: 'source.js', before: 'old\n', after: 'new\n' }],
  });
  const noEffect = await delivery.observeWrite(root, token, { success: false });
  await writeFile(path.join(root, 'source.js'), 'new\n');
  for (const write of [token, { ...token, success: false }, noEffect]) {
    const result = await delivery.reconcile(root, baseline, [write]);
    assert.equal(result.fragments.length, 0);
    assert.equal(result.unknown.length, 1);
  }
});

test('merged child worktree effects are verified against the actual main delivery', async (t) => {
  const root = await fixture(t, { 'source.js': 'old\n' });
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'initial');
  const child = `${root}-child`;
  t.after(() => rm(child, { recursive: true, force: true }));
  git(root, 'worktree', 'add', '-qb', 'child', child);
  const baseline = await delivery.captureBaseline(root);
  const childBaseline = await delivery.captureBaseline(child);
  const write = await edit(child, 'source.js', 'old\n', 'child delivered\n', { actor: 'child' });
  git(child, 'add', '.');
  git(child, 'commit', '-qm', 'child delivery');
  git(root, 'merge', '--ff-only', 'child');
  const result = await delivery.reconcile(root, baseline, [], {
    worktrees: [{ baseline: childBaseline, writes: [write] }],
  });
  assert.equal(result.fragments.length, 1);
  assert.equal(result.fragments[0].actor, 'child');
  assert.equal(result.fragments[0].after, 'child delivered\n');
  assert.equal(result.fragments[0].fileVersion, result.snapshot.layers.worktree['source.js']!.hash);
  await writeFile(path.join(root, 'source.js'), 'different main delivery\n');
  const changed = await delivery.reconcile(root, baseline, [], {
    worktrees: [{ baseline: childBaseline, writes: [write] }],
  });
  assert.equal(
    changed.fragments.filter((fragment) => fragment.layers.includes('worktree')).length,
    0,
  );
  assert.equal(
    changed.unknown.some((item) => item.path === 'source.js'),
    true,
  );
});

test('identical text in a second location is not attributed to the first tool edit', async (t) => {
  const root = await fixture(t, { 'source.js': 'first\nold\nseparator\nsecond\nold\n' }, false);
  const baseline = await delivery.captureBaseline(root);
  const write = await edit(root, 'source.js', 'first\nold\n', 'first\nnew\n');
  await writeFile(path.join(root, 'source.js'), 'first\nnew\nseparator\nsecond\nnew\n');
  const result = await delivery.reconcile(root, baseline, [write]);
  assert.equal(result.fragments.length, 1);
  assert.equal(result.fragments[0].oldStart, 2);
  assert.equal(result.unknown.length, 1);
  assert.equal(result.unknown[0].oldStart, 5);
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

test('first commit preserves preexisting untracked baseline instead of treating it as a new delivery', async (t) => {
  const root = await fixture(t, { 'source.js': 'existing\nold\n' });
  const baseline = await delivery.captureBaseline(root);
  const write = await edit(root, 'source.js', 'old\n', 'new\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'first commit');
  const result = await delivery.reconcile(root, baseline, [write]);
  assert.equal(result.fragments.length, 1);
  assert.deepEqual(result.fragments[0].layers.sort(), ['head', 'index', 'worktree']);
  assert.deepEqual(result.unknown, []);
});

test('unrelated branch changes stay unknown without task write evidence', async (t) => {
  const root = await fixture(t, { 'source.js': 'original\n' });
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'initial');
  const original = git(root, 'rev-parse', 'HEAD');
  git(root, 'switch', '-qc', 'other');
  await writeFile(path.join(root, 'source.js'), 'other author\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'other');
  git(root, 'checkout', '-q', original);
  const baseline = await delivery.captureBaseline(root);
  git(root, 'switch', '-q', 'other');
  const result = await delivery.reconcile(root, baseline);
  assert.equal(result.fragments.length, 0);
  assert.equal(
    result.unknown.some((item) => item.path === 'source.js'),
    true,
  );
});

test('same source blob retains distinct staged and worktree caller contracts', async (t) => {
  const root = await fixture(t, { 'source.js': 'old\n', 'caller.js': 'returns false\n' });
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'initial');
  const baseline = await delivery.captureBaseline(root, {
    scope: ['source.js'],
    dependencies: { 'source.js': ['caller.js'] },
  });
  const write = await edit(root, 'source.js', 'old\n', 'new\n');
  git(root, 'add', 'source.js');
  await writeFile(path.join(root, 'caller.js'), 'rejects promise\n');
  const result = await delivery.reconcile(root, baseline, [write]);
  assert.equal(result.fragments.length, 2);
  assert.equal(new Set(result.fragments.map((fragment) => fragment.fileVersion)).size, 1);
  assert.equal(new Set(result.fragments.map((fragment) => fragment.coverageVersion)).size, 2);
});

test('fixed commit comparison takes caller contracts from the specified commit', async (t) => {
  const root = await fixture(t, { 'source.js': 'old\n', 'caller.js': 'old contract\n' });
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'initial');
  const base = git(root, 'rev-parse', 'HEAD');
  await writeFile(path.join(root, 'source.js'), 'new\n');
  await writeFile(path.join(root, 'caller.js'), 'fixed contract\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'target');
  const target = git(root, 'rev-parse', 'HEAD');
  await writeFile(path.join(root, 'caller.js'), 'current contract\n');
  const comparison = await delivery.captureComparison(root, {
    base,
    target,
    scope: ['source.js'],
    dependencies: { 'source.js': ['caller.js'] },
  });
  assert.notEqual(
    comparison.fragments[0].dependencies['caller.js'],
    comparison.snapshot.layers.worktree['caller.js']!.hash,
  );
  assert.equal(
    comparison.fragments[0].dependencies['caller.js'],
    comparison.snapshot.layers.head!['caller.js']!.hash,
  );
});

test('read-only comparison keeps truncated discovery explicitly unknown', async (t) => {
  const root = await fixture(t, { 'a.js': 'a\n', 'b.js': 'b\n' }, false);
  const comparison = await delivery.captureComparison(root, { base: 'empty', maxFiles: 1 });
  assert.equal(
    comparison.unknown.some((item) => item.reason === 'file-count-limit'),
    true,
  );
});

test('repeated edit cycles remain bounded and retain the last correction provenance', async (t) => {
  const root = await fixture(t, { 'source.js': 'old\n' }, false);
  const baseline = await delivery.captureBaseline(root);
  const writes = [];
  for (let i = 0; i < 25; i++)
    writes.push(
      await edit(root, 'source.js', i % 2 ? 'new\n' : 'old\n', i % 2 ? 'old\n' : 'new\n', {
        callId: `call-${i}`,
        actionId: `fix-${i}`,
      }),
    );
  const result = await delivery.reconcile(root, baseline, writes);
  assert.equal(result.fragments.length, 1);
  assert.equal(result.fragments[0].actionId, 'fix-24');
});

test('a baseline from another workspace cannot establish delivery attribution', async (t) => {
  const first = await fixture(t, { 'source.js': 'old\n' }, false);
  const second = await fixture(t, { 'source.js': 'old\n' }, false);
  const baseline = await delivery.captureBaseline(first);
  const write = await edit(second, 'source.js', 'old\n', 'new\n');
  const result = await delivery.reconcile(second, baseline, [write]);
  assert.equal(result.fragments.length, 0);
  assert.equal(
    result.unknown.some((item) => item.reason === 'baseline-workspace-mismatch'),
    true,
  );
});

test('a file omitted by a later quota cannot be mistaken for a verified deletion', async (t) => {
  const root = await fixture(t, { 'source.js': 'old\n' }, false);
  const baseline = await delivery.captureBaseline(root, { maxFiles: 1 });
  const token = await delivery.captureWrite(root, {
    callId: 'delete',
    actor: 'writer',
    paths: ['source.js'],
    edits: [{ path: 'source.js', before: 'old\n', after: '' }],
  });
  await rm(path.join(root, 'source.js'));
  const write = await delivery.observeWrite(root, token);
  await writeFile(path.join(root, 'source.js'), 'recreated\n');
  await writeFile(path.join(root, 'a.js'), 'first\n');
  const result = await delivery.reconcile(root, baseline, [write]);
  assert.equal(result.fragments.length, 0);
  assert.equal(
    result.unknown.some((item) => item.reason === 'file-count-limit'),
    true,
  );
});

test('unreadable declared dependencies cannot produce reusable source coverage', async (t) => {
  const root = await fixture(
    t,
    { 'source.js': 'old\n', 'caller.js': 'large caller contract\n' },
    false,
  );
  const baseline = await delivery.captureBaseline(root, {
    maxFileBytes: 8,
    dependencies: { 'source.js': ['caller.js'] },
  });
  const write = await edit(root, 'source.js', 'old\n', 'new\n');
  const result = await delivery.reconcile(root, baseline, [write]);
  assert.equal(result.fragments.length, 0);
  assert.equal(
    result.unknown.some(
      (item) => item.path === 'source.js' && item.reason === 'dependency-unavailable',
    ),
    true,
  );
});

test('literal dollar substitution syntax in source is preserved as tool output', async (t) => {
  const root = await fixture(t, { 'source.js': 'old\n' }, false);
  const baseline = await delivery.captureBaseline(root);
  const token = await delivery.captureWrite(root, {
    callId: 'literal',
    actor: 'writer',
    paths: ['source.js'],
    edits: [{ path: 'source.js', before: 'old\n', after: '$&\n' }],
  });
  await writeFile(path.join(root, 'source.js'), '$&\n');
  const result = await delivery.reconcile(root, baseline, [
    await delivery.observeWrite(root, token),
  ]);
  assert.equal(result.fragments.length, 1);
  assert.equal(result.fragments[0].after, '$&\n');
});

test('empty-file rename and deletion are delivered filesystem effects', async (t) => {
  const root = await fixture(t, { 'old.js': '', 'delete.js': '' });
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'initial');
  const baseline = await delivery.captureBaseline(root);
  const token = await delivery.captureWrite(root, {
    callId: 'empty',
    actor: 'writer',
    paths: ['old.js', 'new.js', 'delete.js'],
    edits: [
      { path: 'old.js', before: '', after: '', change: 'deleted' },
      { path: 'new.js', before: '', after: '', change: 'added' },
      { path: 'delete.js', before: '', after: '', change: 'deleted' },
    ],
  });
  await rm(path.join(root, 'old.js'));
  await rm(path.join(root, 'delete.js'));
  await writeFile(path.join(root, 'new.js'), '');
  const result = await delivery.reconcile(root, baseline, [
    await delivery.observeWrite(root, token),
  ]);
  assert.equal(result.fragments.filter((fragment) => fragment.change === 'deleted').length, 2);
  assert.equal(result.fragments.filter((fragment) => fragment.change === 'added').length, 1);
  assert.deepEqual(result.unknown, []);
});

test('a unique empty-file move is recognized while same-path rename has no delivery', async (t) => {
  const root = await fixture(t, { 'old.js': '' }, false);
  const baseline = await delivery.captureBaseline(root);
  const token = await delivery.captureWrite(root, {
    callId: 'move',
    actor: 'writer',
    paths: ['old.js', 'new.js'],
    edits: [
      { path: 'old.js', before: '', after: '', change: 'deleted' },
      { path: 'new.js', before: '', after: '', change: 'added' },
    ],
  });
  await rm(path.join(root, 'old.js'));
  await writeFile(path.join(root, 'new.js'), '');
  const result = await delivery.reconcile(root, baseline, [
    await delivery.observeWrite(root, token),
  ]);
  assert.equal(result.fragments.length, 1);
  assert.equal(result.fragments[0].change, 'renamed');
  assert.equal(result.fragments[0].oldPath, 'old.js');
  const unchanged = await delivery.captureBaseline(root);
  const samePath = await delivery.captureWrite(root, {
    callId: 'same',
    actor: 'writer',
    paths: ['new.js'],
    edits: [{ path: 'new.js', before: '', after: '', change: 'renamed' }],
  });
  const noChange = await delivery.reconcile(root, unchanged, [
    await delivery.observeWrite(root, samePath),
  ]);
  assert.equal(noChange.fragments.length, 0);
  assert.deepEqual(noChange.unknown, []);
});

test('Git tree truncation remains unknown even when the current index has no files', async (t) => {
  const root = await fixture(t, { 'a.js': 'a\n', 'b.js': 'b\n' });
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'initial');
  git(root, 'rm', '-q', 'a.js', 'b.js');
  const comparison = await delivery.captureComparison(root, {
    base: 'HEAD',
    target: 'index',
    maxFiles: 1,
  });
  assert.equal(
    comparison.unknown.some((item) => item.reason === 'file-count-limit'),
    true,
  );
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

test('unchanged context does not exhaust alignment bounds for a tiny edit in a large source', async (t) => {
  const body = Array.from({ length: 3000 }, (_, i) => `line ${i}\n`).join('');
  const root = await fixture(t, { 'source.js': body }, false);
  const baseline = await delivery.captureBaseline(root);
  const write = await edit(root, 'source.js', 'line 1500\n', 'changed\n');
  const result = await delivery.reconcile(root, baseline, [write]);
  assert.equal(result.fragments.length, 1);
  assert.equal(result.fragments[0].oldStart, 1501);
  assert.equal(result.fragments[0].newStart, 1501);
  assert.equal(result.fragments[0].after, 'changed\n');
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
