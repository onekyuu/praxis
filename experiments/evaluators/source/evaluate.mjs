import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { inspectAdmin, checkReplay, responsibilities } from './admin-web.mjs';
import { analyzer, batchJSON, readBatch, readSeal, saveBatch } from './batch.mjs';
import { calibrate } from './calibrate.mjs';
import { indexProject, parserVersions } from './project.mjs';
import { report } from './report.mjs';
import { scoreReview } from './review-score.mjs';
import { generationSources, scoreGeneration } from './generation-score.mjs';
import { generationTargets } from '../../projects/generation.mjs';
import { frozenMaterials } from '../../projects/inputs.mjs';
import {
  legacyEvidenceVersion,
  usesCurrentTasks,
  verificationPacket,
} from '../../projects/review-evidence.mjs';
import { coveredRules, dimension } from '../../projects/capabilities.mjs';
import { loadCalibration, readCalibration, scoringCriteria } from '../../projects/calibration.mjs';
import { script } from './scripts.mjs';
import { projectPackets, importOpinions, reconcile } from './reviews.mjs';
import { fingerprint, inside, openProject, rubric, scan, sha256, standards } from './snapshot.mjs';

export function evaluate(registration, calibration, opinions) {
  const dir = readBatch(registration);
  const frozen = readSeal(dir, 'frozen');
  if (
    [
      'project-index-v1',
      'project-generation-v1',
      'project-review-v1',
      'project-review-v2',
    ].includes(frozen.version)
  ) {
    assert(!calibration && !opinions, '单份目标只读取本批次中独立封存的材料');
    return evaluateTarget(registration, dir, frozen);
  }
  assert.equal(frozen.version, rubric.version, '版本不符，拒绝旧 R1 登记');
  assert.deepEqual(frozen.standards, standards(), '指导或验收规则摘要变化');
  assert.deepEqual(frozen.rubric, rubric, '适用责任或状态定义变化');
  assert.equal(sha256(fs.readFileSync(inside(dir, 'plan.md'))), frozen.plan, '计划摘要变化');
  const requirements = scan(inside(dir, 'requirements'));
  assert.equal(requirements.digest, frozen.requirements, '需求或项目约定摘要变化');
  const requirement = requirements.files.get('pc-admin-requirements.md');
  assert(requirement?.trim(), '缺少原始需求');
  const root = inside(path.resolve(import.meta.dirname, '../..'), 'evidance');
  const aliases = new Set();
  assert(
    frozen.projects.length === 2 && new Set(frozen.projects.map((p) => p.digest)).size === 2,
    '需要两份不同的 admin-web 原件',
  );
  const deliveries = frozen.projects.map((input) => {
    for (const id of [input.id, input.repeat]) {
      assert(
        typeof id === 'string' && /^[a-z0-9]{4,16}$/.test(id) && !aliases.has(id),
        '匿名编号无效或重复',
      );
      aliases.add(id);
    }
    return { input, project: openProject(root, input) };
  });
  const checks = calibrate(calibration);
  const packets = {};
  function inspect({ input, project }, id) {
    const { pages, conventions } = input;
    const index = indexProject(project.files, { pages, conventions });
    const decisions = index.exports.map((entry) => ({
      rule: 'MOD-08',
      ...entry,
      status: checks.program.passed ? entry.status : 'UNKNOWN',
    }));
    for (const { file } of index.files) {
      if (!script.test(file) || index.exports.some((item) => item.file === file)) continue;
      const gap = index.gaps.find((item) => item.file === file);
      decisions.push({
        rule: 'MOD-08',
        file,
        status: gap || !checks.program.passed ? 'UNKNOWN' : 'NOT_TRIGGERED',
        reason: gap?.reason ?? '未发现模块导出',
      });
    }
    const binding = fingerprint({
      source: project.digest,
      analyzer: checks.analyzer,
      pages,
      conventions,
      standards: checks.standards,
    });
    const csv = inspectAdmin(index);
    decisions.push(...responsibilities(index, csv));
    return { id, binding, index, decisions, csv };
  }
  const projects = deliveries.map((d) => inspect(d, d.input.id));
  const repeated = deliveries.toReversed().map((d) => inspect(d, d.input.repeat));
  const differences = [...checks.semantic.differences];
  if (!checks.program.passed) differences.push('程序对照校准未通过');
  for (const [i, { input, project }] of deliveries.entries()) {
    const first = projects[i];
    const repeat = repeated.find((r) => r.id === input.repeat);
    const stable = isDeepStrictEqual(first, { ...repeat, id: input.id });
    first.repeat = { id: input.repeat, stable, digest: fingerprint(repeat) };
    if (!stable) {
      differences.push(input.id + ' 匿名换名或换序后实判变化');
      first.repeat.evidence = repeat;
      for (const row of first.decisions) row.status = 'UNKNOWN';
    }
    first.inventory = project.inventory;
    first.tools = input.tools;
    first.provenance = input.provenance;
    first.issues = checkReplay(first, frozen.expected[input.id]);
    differences.push(...first.issues.map((issue) => input.id + ' ' + issue));
    for (const [n, request] of projectPackets(
      input.id,
      project.files,
      requirement,
      first.decisions,
    ).entries()) {
      packets['review-' + input.id + '-' + n] = request;
    }
  }
  const reviews = opinions
    ? importOpinions(
        Object.values(packets),
        readSeal(readBatch(opinions), 'opinions'),
        frozen.authorizedReviews ?? [],
        checks,
      )
    : [];
  for (const project of projects) reconcile(project, reviews);
  const results = {
    opinionsBatch: opinions,
    registration,
    frozen: fingerprint(frozen),
    checks,
    projects,
    differences,
    reviews,
    outcome: {
      completed: true,
      calibrated: !differences.length,
      optimization: '未评估',
      adopted: false,
    },
  };
  return { results, packets };
}

// 整树快照共用只读索引，实际交付允许采用与合成对照不同的目录结构。
function evaluateTarget(registration, dir, frozen) {
  assert(typeof frozen.project === 'string' && frozen.project.trim(), '缺少冻结项目名');
  const snapshot = scan(inside(dir, 'source'), frozen);
  assert.equal(snapshot.digest, frozen.target, '完整目标树摘要变化');
  const index = indexProject(snapshot.files, { conventions: frozen.conventions });
  const tools = analyzer({ scripts: [...snapshot.files.keys()].some((file) => script.test(file)) });
  tools.stacks = parserVersions(index);
  const results = {
    registration,
    frozen: fingerprint(frozen),
    project: frozen.project,
    target: snapshot.digest,
    inventory: snapshot.inventory,
    index,
    analyzer: tools,
    outcome: { completed: true, optimization: '未评估', adopted: false },
    binding: fingerprint({
      target: snapshot.digest,
      tools,
      stacks: index.stacks,
      conventions: frozen.conventions,
    }),
  };
  const version = frozen.conditions?.evidenceVersion;
  const current = usesCurrentTasks(version);
  const revised = current || version === legacyEvidenceVersion;
  assert(version === undefined || version === 'project-evidence-v2.1' || revised, '未知取证判据');
  if (revised)
    assert(
      ['project-generation-v1', 'project-review-v2'].includes(frozen.version),
      '取证版本不适用',
    );
  const packets = {};
  function prepareVerification(rows, reviews, submission) {
    if (!revised) return;
    const packet = verificationPacket(frozen.project, snapshot.files, rows, submission, version);
    packets.verification = packet;
    results.packetDigest = sha256(batchJSON(packet));
    for (const review of reviews)
      assert.equal(review.packetDigest, results.packetDigest, '复核实收材料摘要不符');
  }
  if (frozen.version === 'project-generation-v1') {
    const input = frozenMaterials(frozen.project, current ? undefined : 2);
    assert.equal(frozen.input, fingerprint(input.frozen), '生成题版不符');
    const calibration = frozen.calibration ? readCalibration(frozen.calibration) : null;
    assert.equal(frozen.criteria, scoringCriteria(calibration), '生成判据变化');
    const { groups, sessions } = loadCalibration(calibration);
    const expected = generationTargets(frozen.project);
    const rules = Object.fromEntries(expected.map(({ rule }) => [rule, dimension(rule)]));
    const opinions = fs.existsSync(path.join(dir, 'opinions.json'))
      ? readSeal(dir, 'opinions')
      : [];
    const { authorizedSessions = [], author } = frozen;
    assert(typeof author === 'string' && author.trim(), '缺少交付会话身份');
    assert(
      Array.isArray(authorizedSessions) &&
        authorizedSessions.every((id) => id !== author && !sessions.includes(id)),
      '禁止自评或复用校准会话',
    );
    const eligible = coveredRules(groups);
    prepareVerification(expected, opinions);
    const stack = { 'commerce-web': 'next', 'business-api': 'python', 'workspace-cli': 'rust' }[
      frozen.project
    ];
    const unavailable = stack && !index.stacks?.[stack]?.available;
    const scored = scoreGeneration(
      {
        target: snapshot.digest,
        criteria: frozen.criteria,
        expected,
        rules,
        opinions,
        authorizedSessions,
        evidenceVersion: version,
        eligible: unavailable ? new Set() : eligible,
      },
      generationSources(snapshot, index.files, revised),
    );
    results.generation = {
      ...scored,
      opinions,
      capabilities: groups,
      requirements: input.frozen.requirements,
      start: input.frozen.seed,
    };
  }
  if (frozen.version === 'project-review-v1' || frozen.version === 'project-review-v2') {
    if (current) {
      const input = frozenMaterials(frozen.project);
      assert.equal(frozen.input, fingerprint(input.frozen), '审查题版不符');
    }
    const roots = readSeal(dir, 'roots');
    assert.equal(fingerprint(roots), frozen.roots, '预设审查根因摘要变化');
    if (frozen.version === 'project-review-v1')
      assert(
        roots.every((row) => !('anchors' in row || 'equivalents' in row)),
        '旧版审查不接受新版定位判据',
      );
    else
      assert(
        roots.every((row) => row.variant !== 'fail' || row.anchors?.length),
        '新版违规根因必须登记核心位置',
      );
    const answer = fs.existsSync(path.join(dir, 'answer.json')) ? readSeal(dir, 'answer') : null;
    const checks = fs.existsSync(path.join(dir, 'checks.json')) ? readSeal(dir, 'checks') : [];
    const { target, comparison } = frozen;
    prepareVerification(roots, checks, { comparison, answer });
    results.review = scoreReview(
      {
        target,
        comparison,
        roots,
        answer,
        checks,
        requireRefutation: revised,
        evidenceVersion: version,
      },
      snapshot,
    );
  }
  return { results, packets };
}

if (import.meta.main) {
  try {
    const [registration, out, calibration, opinions, ...extra] = process.argv.slice(2);
    assert(
      registration && out && !extra.length,
      '用法：evaluate.mjs 冻结批次 新批次 [校准批次] [意见批次]',
    );
    const { results, packets } = evaluate(registration, calibration, opinions);
    saveBatch(out, results, report(results), packets);
    if (results.differences?.length) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
