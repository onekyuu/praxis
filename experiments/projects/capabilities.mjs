import assert from 'node:assert/strict';
import { judgmentStatus } from '../evaluators/source/judgment.mjs';

// 一份意见可以同时涉及多个位置。校准按判断方法汇总，只有已核实的适用范围可复用。
const dimensions = {
  源码表达: ['WR'],
  函数与接口: ['FN', 'TEST'],
  文件与模块: ['MOD'],
  数据与状态: ['DATA'],
  前端: ['UI', 'RE', 'JS'],
  服务与语言: ['SVC', 'PY', 'RS'],
};

export function dimension(rule) {
  if (rule === 'MOD-23') return '数据与状态';
  const family = rule.split('-')[0];
  const name = Object.keys(dimensions).find((name) => dimensions[name].includes(family));
  assert(name, '未映射的源码判断维度 ' + rule);
  return name;
}

export function capabilities(controls) {
  return Object.keys(dimensions).map((name) => {
    const samples = controls.filter((row) => dimension(row.rule) === name);
    const seen = new Map(),
      unresolved = new Set();
    const statuses = new Set();
    for (const { rule, expected, rounds } of samples) {
      assert(
        rounds.length === 2 &&
          rounds.every((r) => r.session) &&
          rounds[0].session !== rounds[1].session,
        '缺少独立换序对照',
      );
      if (!rounds.every((row) => row.complete && judgmentStatus({ ...row, rule }) === expected)) {
        unresolved.add(rule);
        continue;
      }
      statuses.add(expected);
      if (['UNKNOWN', 'NOT_TRIGGERED'].includes(expected)) continue;
      if (!seen.has(rule)) seen.set(rule, new Set());
      seen.get(rule).add(expected);
    }
    for (const rule of unresolved) seen.delete(rule);
    const paired = [...seen.keys()]
      .filter((rule) => seen.get(rule).has('FAIL') && seen.get(rule).size > 1)
      .sort();
    return {
      name,
      samples: samples.length,
      observed: [...statuses].sort(),
      paired,
      sides: Object.fromEntries([...seen].map(([rule, values]) => [rule, [...values].sort()])),
      supported: paired.length ? [...seen.keys()].sort() : [],
      unresolved: [...unresolved].sort(),
    };
  });
}

export function coveredRules(groups) {
  return new Set(groups.flatMap((group) => group.supported));
}
