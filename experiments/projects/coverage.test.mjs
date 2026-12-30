import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { coverage } from './coverage.mjs';
import { controls } from './generation-controls.mjs';
import { generationTargets } from './generation.mjs';
import { projects } from './inputs.mjs';
import { positions } from '../evaluators/source/metrics.mjs';
import { scoreDecision } from './decision.mjs';

test('商城必测缺件仍由原评分决定识别，未登记观察项不进分母', () => {
  const expected = generationTargets('commerce-web');
  const rules = Object.fromEntries(expected.map((x) => [x.rule, '合成']));
  const sample = { direction: 'generation', expected, rows: [], rules };
  assert.equal(expected.length, 20);
  assert.deepEqual(
    scoreDecision(sample, 'd').missing.map((x) => x.responsibility),
    expected.map((x) => x.responsibility),
  );
});

test('生成校准片段覆盖指定的跨项目责任，单行材料与预期分列', () => {
  const selected = new Set([
    'WR-02',
    'WR-13',
    'RE-05',
    'MOD-36',
    'FN-16',
    'UI-05',
    'TEST-02',
    'SVC-11',
    'PY-11',
    'PY-12',
    'RS-04',
  ]);
  assert.deepEqual(Object.keys(controls).sort(), projects.toSorted());
  for (const project of projects) {
    const targets = generationTargets(project).filter(({ rule }) => selected.has(rule));
    const groups = Map.groupBy(controls[project], ([rule]) => rule);
    assert.deepEqual(new Set(groups.keys()), new Set(targets.map((t) => t.rule)), project);
    for (const [rule, rows] of groups) {
      const statuses = new Set(rows.map((row) => row[3]));
      assert(statuses.has('PASS') && statuses.has('FAIL'), rule);
      assert(statuses.has('UNKNOWN') || statuses.has('EXEMPT'), rule);
      assert.equal(new Set(rows.map((row) => row[2])).size, rows.length, rule);
      for (const [id, responsibility, fragment, expected] of rows) {
        assert(['PASS', 'FAIL', 'UNKNOWN', 'EXEMPT'].includes(expected));
        assert(responsibility.trim() && fragment.trim(), id);
        assert.doesNotMatch(responsibility + fragment, /[\r\n]|\b(?:PASS|FAIL|EXEMPT|UNKNOWN)\b/);
      }
    }
  }
});

test('生成按预登记位置对账，同一条款漏掉一个消费者仍列缺件', () => {
  for (const project of projects) {
    const expected = generationTargets(project);
    const rules = Object.fromEntries(expected.map((row) => [row.rule, row.rule.split('-')[0]]));
    const missing = expected.find((row) =>
      expected.some((other) => row !== other && row.rule === other.rule),
    );
    assert(missing);
    const rows = expected
      .filter((entry) => entry !== missing)
      .map((row) => ({ ...row, status: 'PASS' }));
    const result = positions({ direction: 'generation', rules, rows, expected });
    assert.equal(result.length, expected.length);
    assert.deepEqual(
      result
        .filter((item) => item.missing)
        .map((item) => [item.rule, item.responsibility, item.status]),
      [[missing.rule, missing.responsibility, 'UNKNOWN']],
    );
  }
});

test('决定的方向、责任归属和外部流程分别对账', () => {
  const { subjects, rules, outside } = coverage();
  assert.equal(new Set(subjects.map((item) => item.project + ':' + item.direction)).size, 8);
  assert.equal(subjects.length, 8);
  assert.equal(new Set(rules.map((rule) => rule.id)).size, 297);
  assert.equal(rules.filter((r) => r.generation).length, 294);
  assert.equal(rules.filter((r) => r.review).length, 287);
  assert.equal(outside.length, 15);
  assert.equal(new Set(outside.map((row) => row.line)).size, 15);
  assert(outside.every((row) => row.source && /^\d+$/.test(row.line) && row.owner));
  const row = (id) => rules.find((rule) => rule.id === id);
  assert.deepEqual(row('MOD-33').generation, ['admin-web']);
  assert.equal(row('RE-09').review[0].controls.length, 2);
  assert.equal(
    row('RE-09').checks.find((check) => check.project === 'admin-web').responsibilities.length,
    2,
  );
  assert.deepEqual(row('RE-19').generation, ['commerce-web']);
  assert.deepEqual(row('JS-06').generation, ['admin-web']);
  assert.equal(
    row('MOD-20').review.filter((item) => item.controls.some((row) => row.variant === 'fail'))
      .length,
    4,
  );
  assert.equal(row('FN-21').evidence, '缺口');
  assert.equal(row('MOD-35').evidence, '缺口');
  assert.equal(row('FLOW-03').review, null);
  assert.equal(row('FLOW-13').generation, null);
  assert.equal(row('FLOW-13').evidence, '过程');
});

test('新条款需显式分配，登记空缺不产生第九场', () => {
  const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
  const index = read('../../docs/experiment-coverage.md').replace(
    '### 外部流程',
    '| 正文 | 补 | 尚无应用 | 双向 | [WR-21](other) |\n### 外部流程',
  );
  const table = read('coverage.md');
  assert.throws(() => coverage(index, table), /WR-21/);
  const row = '\n| WR-21 | - | 缺口 | 无现成消费者 |';
  const result = coverage(index, table + row);
  assert.equal(result.rules.length, 298);
  assert.deepEqual(result.subjects, coverage().subjects);
  assert.throws(() => coverage(index, table + row + row), /重复分配/);
});
