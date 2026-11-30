import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import * as delivery from '../../src/hooks/delivery.js';
import { edit, fixture } from './delivery-fixture.js';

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

test('repeated edit cycles remain bounded and retain the last correction provenance', async (t) => {
  const root = await fixture(t, { 'source.js': 'old\n' }, false);
  const baseline = await delivery.captureBaseline(root);
  const writes: delivery.WriteRecord[] = [];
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
