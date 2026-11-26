import assert from 'node:assert/strict';
import { createMockApi as createA } from '../candidates/a/src/mock-api.ts';
import { createMockApi as createB } from '../candidates/b/src/mock/api.ts';
import { createStore } from '../candidates/b/src/mock/store.ts';
import { emit } from './common.mjs';

const memory = () => {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
};
const create = {
  a: (user) => createA(memory(), user),
  b: (user) => createB(createStore(memory()), user),
};
const results = {};
for (const group of ['a', 'b']) {
  const a = group === 'a';
  const history = create[group](2);
  if (a) history.saveUserRole(3, 'minister', 2);
  else history.updateRole(3, 'minister', 2);
  const rows = history.schedules({ leaderId: 3 }).data;
  const options = (a ? history.leaders().data.list : history.scheduleOptions().data.leaders).map(
    (row) => row.userId,
  );
  assert.equal(rows.total, 2);
  assert.equal(options.includes(3), !a);
  const bounds = create[group](1);
  const input = { name: '测'.repeat(80), color: '#123456', sortOrder: -1, isActive: true };
  const saved = (a ? bounds.saveCategory(1, input) : bounds.saveCategory(input, 1)).data;
  assert.equal(saved.name.length, 80);
  assert.equal(saved.sortOrder, -1);
  const rename = create[group](1);
  const category = rename.categories().data.find((row) => row.name === '出差');
  assert.ok(category);
  const trips = () => (a ? rename.dashboard().weeklyTrips : rename.dashboard().data.weekTrips);
  const before = trips();
  const updated = { ...category, name: '出差（外出）' };
  if (a) rename.saveCategory(category.id, updated);
  else rename.saveCategory(updated, category.id);
  const after = trips();
  assert.equal(before, 1);
  assert.equal(after, a ? 1 : 0);
  const retry = create[group](1);
  const counts = Array.from({ length: 3 }, () => {
    const { sentCount, failedCount, skippedCount } = retry.sendDaily('2026-11-26').data;
    return { sentCount, failedCount, skippedCount };
  });
  assert.deepEqual(
    counts.map((row) => Object.values(row)),
    [
      [2, 1, 2],
      [0, 1, 4],
      [0, 0, 5],
    ],
  );
  results[group] = {
    historicalLeader: {
      scheduleIds: rows.list.map((row) => row.id),
      total: rows.total,
      filterOptions: options,
    },
    categoryBounds: { acceptedNameLength: saved.name.length, acceptedSortOrder: saved.sortOrder },
    categoryRename: { before, after },
    retry: counts,
  };
}
emit(results);
