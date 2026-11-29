import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import * as delivery from '../../src/hooks/delivery.js';
import { fixture, git } from './delivery-fixture.js';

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
