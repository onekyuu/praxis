import assert from 'node:assert/strict';
import { analyzer } from '../evaluators/source/batch.mjs';
import { fingerprint } from '../evaluators/source/snapshot.mjs';
import { independentInput } from '../native.mjs';
import { indexProject, parserVersions } from '../evaluators/source/project.mjs';
import { coverage, dimension, requiredPositions, scoringCriteria } from './coverage.mjs';
import { evidenceVersion } from './review-evidence.mjs';
import { verificationReferences } from './verification.mjs';
import { frozenMaterials, projects, subjects } from './inputs.mjs';

// 预检仅核本版固定材料及可用工具，不授予调用权限。
export async function preflight(scope = subjects) {
  assert(Array.isArray(scope), '项目范围须为数组');
  const selectedSubjects = scope.map(({ project, direction }) =>
    subjects.find((s) => s.project === project && s.direction === direction),
  );
  assert(
    scope.length &&
      selectedSubjects.every(Boolean) &&
      new Set(selectedSubjects).size === scope.length,
    '未知或重复项目方向',
  );
  const { rules } = coverage();
  const inputs = {},
    parsers = {},
    checks = [];
  const blockers = new Set();
  for (const project of projects) {
    const selected = scope.filter((subject) => subject.project === project);
    if (!selected.length) continue;
    const input = frozenMaterials(project);
    inputs[project] = fingerprint(input.frozen);
    const index = indexProject(input.review);
    parsers[project] = { stacks: parserVersions(index), gaps: index.gaps };
    const unavailable = Object.entries(parsers[project].stacks).filter(
      ([, info]) => !info.available,
    );
    for (const [name] of unavailable) blockers.add(project + ' ' + name + ' 解析不可用');
    if (!unavailable.length) {
      const { check } = await import('./' + project + '/check.mjs');
      await check(input.review);
    }
    for (const { direction } of selected) {
      verificationReferences({ project, direction }, input.seed);
      const expected = requiredPositions({ project, direction }, input);
      const requiredRules = [...new Set(expected.map((row) => row.rule))];
      const areas = [...new Set(requiredRules.map(dimension))];
      const conditional = [],
        observations = [],
        processOnly = [];
      for (const rule of rules) {
        if (
          requiredRules.includes(rule.id) ||
          !rule[direction]?.some((item) => (item.project ?? item) === project)
        )
          continue;
        if (rule.evidence === '过程') processOnly.push(rule.id);
        else if (rule.evidence === '条件') conditional.push(rule.id);
        else observations.push(rule.id);
      }
      checks.push({
        project,
        direction,
        expected,
        requiredRules,
        areas,
        gaps: direction === 'review' ? index.gaps : [],
        conditional,
        observations,
        processOnly,
      });
    }
  }
  const tools = analyzer({
    scripts: scope.some(({ project }) => project.endsWith('-web')),
    project: true,
  });
  tools.stacks = Object.fromEntries(
    Object.entries(parsers).map(([project, info]) => [project, info.stacks]),
  );
  return {
    evidenceVersion,
    inputs,
    criteria: scoringCriteria(),
    analyzer: tools,
    parsers,
    checks,
    blockers: [...blockers],
    authorizedToLaunch: false,
  };
}

export function checkProducts(slots, products) {
  const groups = new Set(slots.map((slot) => slot.group));
  groups.delete('disabled');
  const packages = new Set();
  for (const group of groups) {
    const product = products?.[group];
    assert(
      product &&
        /^\d+\.\d+\.\d+[\w.+-]*$/.test(product.version) &&
        /^[a-f0-9]{64}$/.test(product.digest),
      '缺少产品包身份 ' + group,
    );
    const { version, digest, client, source } = product;
    assert.deepEqual(
      product,
      { version, digest, client, ...(source !== undefined && { source }) },
      '产品只登记版本、摘要、客户端与计量包',
    );
    independentInput(client);
    if (source !== undefined) independentInput(source, { recursive: true });
    assert(!packages.has(product.digest), '不同产品组不能使用同一包');
    packages.add(product.digest);
  }
  assert.deepEqual(new Set(Object.keys(products)), groups, '产品组与排程不符');
}
