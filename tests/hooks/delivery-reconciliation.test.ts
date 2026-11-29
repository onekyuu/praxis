import assert from 'node:assert/strict';
import { writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import * as delivery from '../../src/hooks/delivery.js';
import { edit, fixture, git } from './delivery-fixture.js';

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
