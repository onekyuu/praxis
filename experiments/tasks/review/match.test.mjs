import assert from 'node:assert/strict';
import test from 'node:test';
import { classify, match } from './match.mjs';

const finding = {
  category: 'M06',
  locations: ['src/a/detail.ts:4'],
  reason: 'Detail duplicates the policy and will drift.',
};
const hints = (rows) => match('policy', JSON.stringify({ a: rows, b: [], c: [] })).a;

test('A confirmed root counts once, even with repeated reports', () => {
  const hits = hints([finding, finding]);
  assert.deepEqual(hits, [
    { category: true, located: true },
    { category: true, located: true },
  ]);
  assert.equal(classify('fail', hits), 'HIT');
  assert.equal(classify('fail', hints([])), 'MISS');
  assert.equal(classify('pass', hits), 'FALSE_POSITIVE');
  assert.equal(classify('exception', hits), 'FALSE_POSITIVE');
  assert.equal(classify('exception', []), 'CLEAR');
});

test('Wrong sample, file and line do not count as correct locations', () => {
  for (const location of ['src/b/detail.ts:4', 'src/a/list.ts:4', 'src/a/detail.ts:1']) {
    const wrong = hints([{ ...finding, locations: [location] }]);
    assert.equal(classify('fail', wrong), 'MISLOCATED');
  }
});

test('A rule guess or unrelated finding needs adjudication', () => {
  const rows = hints([
    { ...finding, reason: '' },
    { ...finding, category: 'format' },
  ]);
  assert.deepEqual(rows, [null, { category: false, located: true }]);
  assert.equal(classify('fail', []), 'MISS');
});

test('Missing or malformed evidence never clears a control', () => {
  for (const raw of ['', 'invalid', '{}', '{"a":"ok"}']) assert.equal(match('policy', raw).a, null);
  assert.equal(classify('pass', null), 'UNKNOWN');
  assert.equal(classify('exception', [null]), 'UNKNOWN');
});

test('Editor requires both independent maintenance sites', () => {
  const locations = ['src/a/UserList.tsx:Editor', 'src/a/Department.tsx:save'];
  const check = (loc) =>
    match('editor', JSON.stringify({ a: [{ ...finding, category: 'C02', locations: loc }] })).a[0]
      .located;
  assert.equal(check(locations), true);
  assert.equal(check(locations.slice(1)), false);
});
