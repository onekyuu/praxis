import assert from 'node:assert/strict';
import { analyzer } from '../evaluators/source/batch.mjs';
import { fingerprint } from '../evaluators/source/snapshot.mjs';
import { indexProject, parserVersions } from '../evaluators/source/project.mjs';
import { coverage, requiredPositions } from './coverage.mjs';
import { evidenceVersion } from './review-evidence.mjs';
import { verificationReferences } from './verification.mjs';
import { frozenMaterials, projects, subjects } from './inputs.mjs';
import { loadCalibration, scoringCriteria } from './calibration.mjs';
import { coveredRules, dimension } from './capabilities.mjs';

// 预检只回答能检查什么。发题权限和预算在 run 中独立核实。
export async function preflight(calibration, scope = subjects) {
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
  const { groups, sessions } = loadCalibration(calibration);
  const supported = coveredRules(groups);
  const calibrationByRule = Object.fromEntries(
    groups.flatMap((group) =>
      group.supported.map((rule) => [
        rule,
        {
          paired: group.paired.includes(rule),
          observed: group.sides[rule],
        },
      ]),
    ),
  );
  const inputs = {},
    parsers = {},
    checks = [];
  const blockers = new Set();
  if (!sessions.length) blockers.add('缺少独立校准证据');
  const needed = new Map();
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
      const uncovered = requiredRules.filter((rule) => !supported.has(rule));
      for (const rule of uncovered) {
        const name = dimension(rule);
        if (!needed.has(name)) needed.set(name, new Set());
        needed.get(name).add(rule);
      }
      checks.push({
        project,
        direction,
        expected,
        requiredRules,
        areas,
        uncovered,
        calibration: Object.fromEntries(
          requiredRules.map((rule) => [rule, calibrationByRule[rule] ?? null]),
        ),
        gaps: direction === 'review' ? index.gaps : [],
        conditional,
        observations,
        processOnly,
      });
    }
  }
  for (const [name, missing] of needed)
    blockers.add(name + ' 缺少适用证据 ' + [...missing].sort().join('、'));
  const tools = analyzer({ scripts: scope.some(({ project }) => project.endsWith('-web')) });
  tools.stacks = Object.fromEntries(
    Object.entries(parsers).map(([project, info]) => [project, info.stacks]),
  );
  return {
    evidenceVersion,
    inputs,
    criteria: scoringCriteria(calibration),
    analyzer: tools,
    parsers,
    capabilities: groups,
    calibrationSessions: sessions.length,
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
    assert(product.evidence?.trim(), '缺少版本依据 ' + group);
    if (group === 'stable') assert(product.adopted === true, '稳定版尚未采纳');
    if (group === 'previous' || group === 'current')
      assert(product.released === true, '缺少正式版本依据');
    assert(!packages.has(product.digest), '不同产品组不能使用同一包');
    packages.add(product.digest);
  }
}
