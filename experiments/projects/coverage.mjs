import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { materials, subjects } from './inputs.mjs';
import { generationTargets } from './generation.mjs';
import { reviewPositions, reviewRoots } from './review-evidence.mjs';

export function requiredPositions({ project, direction }, input) {
  return direction === 'generation'
    ? generationTargets(project)
    : reviewPositions(reviewRoots(project, input));
}

export const directionKey = ({ project, direction }) => project + '/' + direction;

const names = { A: 'admin-web', B: 'business-api', C: 'commerce-web', R: 'workspace-cli' };
const read = (file) => fs.readFileSync(join(import.meta.dirname, file), 'utf8');
const cells = (text) =>
  text
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) =>
      line
        .split('|')
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );

function allocations(table) {
  const allocation = new Map();
  for (const [range, letters, evidence, entry] of cells(table).slice(2)) {
    const [, family, segments] = /^([A-Z]+)-([\d,-]+)$/.exec(range) ?? [];
    assert(
      segments && entry && ['条件', '混合', '源码', '过程', '缺口'].includes(evidence),
      '分配行错误 ' + range,
    );
    const projects = letters === '-' ? [] : [...letters].map((code) => names[code]);
    assert(projects.every(Boolean) && projects.length === new Set(projects).size);
    assert.equal(projects.length === 0, evidence === '缺口');
    for (const segment of segments.split(',')) {
      const [, from, to = from] = /^(\d\d)(?:-(\d\d))?$/.exec(segment) ?? [];
      assert(from && from <= to, '范围错误 ' + segment);
      for (let n = Number(from); n <= Number(to); n++) {
        const id = family + '-' + String(n).padStart(2, '0');
        assert(!allocation.has(id), '重复分配 ' + id);
        allocation.set(id, { projects, evidence, entry });
      }
    }
  }
  return allocation;
}

export function coverage(
  index = read('../../docs/experiment-coverage.md'),
  table = read('coverage.md'),
  // 历史判据摘要仍从原始分配表复算，当前命令显式选用修订版。
  rootsFor = (project) => materials(project).roots,
) {
  const [body, external] = index.split('### 外部流程');
  const map = allocations(table);
  const roots = new Map(Object.values(names).map((project) => [project, rootsFor(project)]));
  const targets = new Map(
    Object.values(names).map((project) => [project, generationTargets(project)]),
  );
  const rules = [];
  for (const [, , condition, scope, link] of cells(body)) {
    const id = link?.match(/^\[([A-Z]+-\d+)\]/)?.[1];
    if (!id) continue;
    assert(map.has(id), '缺少分配或标识重复 ' + id);
    const { projects, evidence, entry } = map.get(id);
    map.delete(id);
    assert(['双向', '仅生成', '仅审查'].includes(scope));
    const generation = scope === '仅审查' ? null : projects;
    const review =
      scope === '仅生成'
        ? null
        : projects.map((project) => ({
            project,
            controls: roots
              .get(project)
              .filter((item) => item.rule === id)
              .map(({ root, variant, locations, scope: targetScope, equivalents }) => ({
                root,
                variant,
                locations,
                ...(targetScope && { scope: targetScope, equivalents }),
              })),
          }));
    const checks = generation?.map((project) => {
      const responsibilities = targets
        .get(project)
        .filter((row) => row.rule === id)
        .map((row) => row.responsibility);
      let priority = '补充观察';
      if (responsibilities.length) priority = '必测';
      else if (evidence === '条件') priority = '按条件核对';
      else if (evidence === '过程') priority = '过程凭证';
      return { project, priority, responsibilities };
    });
    rules.push({ id, condition, scope, evidence, entry, generation, checks, review });
  }
  assert.deepEqual([...map.keys()], [], '有分配未能对应决定');
  for (const [project, rows] of targets) {
    assert.equal(new Set(rows.map((row) => JSON.stringify(row))).size, rows.length, '重复生成责任');
    for (const { rule } of rows) {
      const item = rules.find((row) => row.id === rule);
      assert(
        item?.generation?.includes(project) && !['过程', '缺口'].includes(item.evidence),
        '生成责任超出分配 ' + project + ' ' + rule,
      );
    }
  }
  for (const [project, entries] of roots)
    for (const root of entries) {
      const row = rules.find((item) => item.id === root.rule);
      assert(
        row?.review?.some((item) => item.project === project) &&
          !['过程', '缺口'].includes(row.evidence),
        '预设对照超出审查范围 ' + root.rule,
      );
    }
  const outside = cells(external)
    .slice(2)
    .map(([source, line, owner]) => ({ source, line, owner }));
  return { subjects, rules, outside };
}

if (import.meta.main) {
  const result = coverage(undefined, undefined, reviewRoots);
  const id = process.argv[2];
  const output = id ? result.rules.find((rule) => rule.id === id) : result;
  assert(output, '未知决定 ' + id);
  console.log(JSON.stringify(output, null, 2));
}
