import assert from 'node:assert/strict';
import fs from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { command } from '../native.mjs';
import { analyzer, readBatch, readSeal } from '../evaluators/source/batch.mjs';
import { fingerprint, inside } from '../evaluators/source/snapshot.mjs';
import { indexProject, parserVersions } from '../evaluators/source/project.mjs';
import { coverage } from './coverage.mjs';
import { generationTargets } from './generation.mjs';
import { evidenceVersion, reviewPositions, reviewRoots } from './review-evidence.mjs';
import { frozenMaterials, projects, subjects } from './inputs.mjs';
import { schedule } from './schedule.mjs';
import { runPosition, verifyPosition } from './session.mjs';
import { nextPosition } from './budget.mjs';
import { loadCalibration, readCalibration, scoringCriteria } from './calibration.mjs';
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
      const expected =
        direction === 'generation'
          ? generationTargets(project)
          : reviewPositions(reviewRoots(project, input));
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

async function run(batch) {
  assert(batch?.startsWith('projects/'), '须指定完整项目本地批次');
  const dir = readBatch(batch);
  const plan = readSeal(dir, 'registration');
  const slots = schedule(plan);
  checkProducts(slots, plan.products);
  const handoff = readCalibration(plan.handoff);
  assert.equal(plan.settings.evidenceVersion, evidenceVersion, '登记须绑定当前取证判据');
  const scope = subjects.filter((subject) =>
    slots.some((slot) => slot.project === subject.project && slot.direction === subject.direction),
  );
  const result = await preflight(handoff, scope);
  assert(!result.blockers.length, result.blockers.join('，'));
  assert.deepEqual(plan.settings.inputs, result.inputs, '题版不同');
  assert.equal(plan.settings.criteria, result.criteria, '判据变化');
  assert.deepEqual(plan.settings.analyzer, result.analyzer, '分析工具变化');
  assert.deepEqual(plan.slots, slots, '预登记顺序变化');
  const authorization = readSeal(dir, 'authorization');
  const ledger = readSeal(dir, 'ledger');
  const position = nextPosition(plan, authorization, ledger);
  const existing = fs
    .readdirSync(dir)
    .filter((name) => name.startsWith('slot-'))
    .sort();
  assert.deepEqual(
    existing,
    slots
      .slice(0, position)
      .map((_, i) => 'slot-' + i)
      .sort(),
    '账本与位置目录不符，保留中断现场',
  );
  for (const { position: i, status, ...usage } of ledger.entries) {
    if (!['generation', 'review'].includes(usage.role)) continue;
    const stored = verifyPosition(inside(dir, 'slot-' + i));
    assert.deepEqual(stored.binding.slot, slots[i], '位置绑定变化');
    assert.deepEqual(stored.binding.settings, plan.settings, '运行条件变化');
    const group = slots[i].group;
    assert.deepEqual(
      stored.binding.product,
      group === 'disabled' ? null : plan.products[group],
      '原件产品包不同',
    );
    assert.deepEqual(stored.record, usage, '账本与原始会话用量不同');
  }
  const slot = slots[position];
  const product = slot.group === 'disabled' ? null : plan.products[slot.group];
  const agent = fs.realpathSync(command('/usr/bin/which', ['codex']));
  const client = fs.realpathSync(process.env.CODEX_HOME || join(homedir(), '.codex'));
  return runPosition({
    slot,
    settings: plan.settings,
    agent,
    client,
    product,
    out: join(dir, 'slot-' + position),
  });
}

if (import.meta.main) {
  try {
    const [mode, batch, ...extra] = process.argv.slice(2);
    assert(
      !extra.length && ['--preflight', '--run'].includes(mode),
      '使用 --preflight [验收器交接批次] 或 --run projects/本地批次',
    );
    if (mode === '--preflight') {
      const calibration = batch ? readCalibration(batch) : null;
      console.log(JSON.stringify(await preflight(calibration), null, 2));
    } else console.log(JSON.stringify(await run(batch)));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
