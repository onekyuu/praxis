import assert from 'node:assert/strict';
import { posix } from 'node:path';
import test from 'node:test';
import { report } from './report.mjs';

function project(id, status, reviewIds) {
  const program = { status: 'UNKNOWN', reason: '仅核实静态消费' };
  return {
    id,
    tools: { vite: '1' },
    provenance: '测试快照',
    repeat: { stable: true },
    index: {
      files: [],
      pages: [],
      selectors: [],
      gaps: [],
      styles: [
        {
          file: 'base.css',
          name: 'row',
          lines: [2],
          owners: ['名录'],
          scope: '全局引入',
          otherConsumers: [],
          consumers: [{ file: 'List.jsx', line: 7 }],
        },
      ],
    },
    csv: { pages: [], targets: [], commonViews: [], shared: false },
    decisions: [
      {
        rule: 'MOD-03',
        key: 'module',
        responsibility: '模块边界',
        program,
        reviewIds,
        status,
        reason: '已核实职责',
      },
      {
        rule: 'UI-25',
        key: 'row',
        responsibility: 'row',
        file: 'base.css',
        lines: [2],
        program,
        reviewIds: [],
        status: 'UNKNOWN',
        reason: '没有匹配的消费证据',
      },
    ],
  };
}

test('首页按责任展示双方结论，保留缺证、原判与可回查的复核依据', () => {
  const checks = {
    analyzer: { node: '24', typescript: '5', prettier: '3' },
    program: { passed: true },
    semantic: {
      rules: {
        'MOD-03': { passed: true, differences: [] },
        'UI-25': { passed: false, differences: ['缺少逆序意见'] },
      },
    },
  };
  const projects = [project('north', 'FAIL', [0]), project('south', 'PASS', [1])];
  const reviews = projects.map(({ id, decisions }) => ({
    session: id,
    status: decisions[0].status,
    reason: '独立意见',
    answer: {
      id,
      rule: 'MOD-03',
      status: decisions[0].status,
      locations: ['download.ts:8'],
      consumers: ['List.jsx:7'],
      impact: '独立维护下载策略',
      exception: '检查同放约束 | 未提供',
    },
  }));
  const text = report({
    registration: 'admin-web/2026-01-01-001',
    checks,
    projects,
    reviews,
    opinionsBatch: 'review/2026-01-01-002',
    differences: [],
    outcome: { calibrated: false },
  });
  const summary = text.split('## north')[0];
  assert.match(summary, /north 1\/2，south 1\/2/);
  assert.match(summary, /MOD-03.*模块边界.*FAIL.*PASS/);
  assert.match(summary, /UI-25.*名录.*UNKNOWN.*UNKNOWN/);
  assert.match(summary, /UI-25.*缺少逆序意见/);
  for (const phrase of [
    '../../review/2026-01-01-002/opinions.json',
    '仅核实静态消费',
    '没有匹配的消费证据',
    'download.ts:8',
    'List.jsx:7',
    '独立维护下载策略',
    '检查同放约束',
  ])
    assert(text.includes(phrase), phrase);
  const unreviewed = report({
    registration: '2026-01-01-001',
    checks,
    projects: [project('north', 'UNKNOWN', []), project('south', 'UNKNOWN', [])],
    reviews: [],
    differences: [],
  });
  assert.match(unreviewed, /north 0\/2，south 0\/2/);
  assert.match(unreviewed, /MOD-03.*模块边界.*UNKNOWN.*UNKNOWN/);
  assert.doesNotMatch(unreviewed, /opinions\.json|意见与反证/);
  for (const body of [text, unreviewed]) {
    const link = body.match(/\[冻结登记\]\(([^)]+)\)/)[1];
    for (const project of ['admin-web', 'review']) {
      assert.equal(
        posix.join('runs', project, '2026-01-02-001', link),
        'runs/admin-web/2026-01-01-001/frozen.json',
      );
    }
  }
});
