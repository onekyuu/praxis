import assert from 'node:assert/strict';
import test from 'node:test';
import { subjects } from './inputs.mjs';
import { schedule, versionGroups } from './schedule.mjs';

const seed = '2c'.repeat(32);
const target = { project: 'commerce-web', direction: 'generation' };
const control = { project: 'business-api', direction: 'review' };

test('调优一对，候选仅对已登记的主选及跨域对照各跑三对', () => {
  const selected = [target];
  const tuning = schedule({ purpose: 'tuning', selected, seed });
  assert.equal(tuning.length, 2);
  assert.deepEqual(new Set(tuning.map((row) => row.group)), new Set(['stable', 'candidate']));
  for (const { group, ...position } of tuning) assert.deepEqual(position, { ...target, repeat: 1 });

  const candidate = schedule({ purpose: 'candidate', selected, controls: [control], seed });
  assert.equal(candidate.length, 12);
  for (const subject of [target, control]) {
    for (const group of ['stable', 'candidate']) {
      assert.deepEqual(
        candidate
          .filter(
            (row) =>
              row.project === subject.project &&
              row.direction === subject.direction &&
              row.group === group,
          )
          .map((row) => row.repeat),
        [1, 2, 3],
      );
    }
  }
  const full = schedule({
    purpose: 'candidate',
    selected: subjects.filter((row) => row.project !== control.project),
    controls: subjects.filter((row) => row.project === control.project),
    seed,
  });
  assert.equal(full.length, 48);
});

test('全量基线 48 个位置，正式三组 72 个，首对计入且每轮每组不重不漏', () => {
  for (const [purpose, count, versions] of [
    ['baseline', 48, ['disabled', 'stable']],
    ['release', 72, ['disabled', 'previous', 'current']],
  ]) {
    const rows = schedule({ purpose, seed });
    assert.deepEqual(versionGroups(purpose), versions);
    assert.deepEqual(rows, schedule({ purpose, seed, concurrency: 2 }));
    assert.equal(rows.length, count);
    assert.deepEqual(rows, schedule({ purpose, seed, selected: subjects.toReversed() }));
    assert.notDeepEqual(rows, schedule({ purpose, seed: 'a1'.repeat(32) }));
    const firstGroups = new Set();
    const blocks = new Set();
    for (let i = 0; i < count; i += versions.length) {
      const block = rows.slice(i, i + versions.length);
      const { project, direction, repeat } = block[0];
      firstGroups.add(block[0].group);
      blocks.add(JSON.stringify([project, direction, repeat]));
      assert.deepEqual(new Set(block.map((row) => row.group)), new Set(versions));
      for (const { group, ...position } of block) {
        assert.deepEqual(position, { project, direction, repeat });
      }
    }
    assert.equal(rows[0].repeat, 1);
    assert.equal(blocks.size, 24);
    assert.deepEqual(firstGroups, new Set(versions));
  }
});

test('拒绝错版方向、非法用途、缺少种子、单域候选、重复或越界的登记', () => {
  const selected = [target];
  const controls = [control];
  for (const invalid of [
    { purpose: 'toString' },
    { purpose: 'baseline', seed: null },
    { purpose: 'baseline', seed: 'x'.repeat(64) },
    { purpose: 'baseline', concurrency: 0 },
    { purpose: 'baseline', concurrency: 1.5 },
    { purpose: 'baseline', concurrency: '2' },
    { purpose: 'baseline', concurrency: null },
    { purpose: 'release', selected },
    { purpose: 'baseline', controls },
    { purpose: 'tuning', selected: [...selected, control] },
    { purpose: 'tuning', selected, controls },
    { purpose: 'tuning', selected: [{ ...target, group: 'stable' }] },
    { purpose: 'tuning', selected: [{ ...target, project: 'unknown' }] },
    { purpose: 'tuning', selected: [{ ...target, direction: 'generate' }] },
    { purpose: 'candidate', selected },
    { purpose: 'candidate', controls },
    { purpose: 'candidate', selected, controls: [{ ...target, direction: 'review' }] },
    { purpose: 'candidate', selected, controls: [control, { ...target }] },
    { purpose: 'candidate', selected: [target, { ...target }], controls },
  ]) {
    assert.throws(() => schedule({ seed, ...invalid }), assert.AssertionError);
  }
});
