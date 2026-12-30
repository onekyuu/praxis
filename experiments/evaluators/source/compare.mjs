import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readBatch, readSeal, saveBatch } from './batch.mjs';
import { compare } from './comparison.mjs';
import { comparisonReport } from './comparison-report.mjs';
import { fingerprint, inside, sha256 } from './snapshot.mjs';
import { reviewPositions, usesCurrentTasks } from '../../projects/review-evidence.mjs';

function sample({ batch, id, sha256: digest }) {
  const data = fs.readFileSync(inside(readBatch(batch), 'results.json'));
  assert.equal(sha256(data), digest, '评价结果摘要变化 ' + batch);
  const result = JSON.parse(data);
  const frozen = readSeal(readBatch(result.registration), 'frozen');
  assert.equal(fingerprint(frozen), result.frozen, '评价结果与原登记不符');
  const source = { batch, sha256: digest, id };
  if (result.generation) {
    assert(
      frozen.version === 'project-generation-v1' && frozen.target === result.target,
      '生成交付与登记不符',
    );
    const { rules, rows, expected } = result.generation;
    return {
      source,
      project: frozen.project,
      direction: 'generation',
      repeat: frozen.repeat ?? 1,
      rules,
      rows,
      expected,
      conditions: {
        ...frozen.conditions,
        requirements: result.generation.requirements,
        start: result.generation.start,
        criteria: frozen.criteria,
        input: frozen.input,
        analyzer: result.analyzer,
        synthetic: frozen.synthetic === true,
      },
      usage: frozen.usage,
    };
  }
  if (result.review) {
    const { target, comparison, rows, extras, disputes } = result.review;
    assert(
      ['project-review-v1', 'project-review-v2'].includes(frozen.version) &&
        frozen.target === target &&
        frozen.comparison === comparison,
      '独立目标或比较点不符',
    );
    let expected;
    const version = frozen.conditions?.evidenceVersion;
    if (usesCurrentTasks(version)) {
      const roots = readSeal(readBatch(result.registration), 'roots');
      assert.equal(fingerprint(roots), frozen.roots, '审查责任与登记不符');
      expected = reviewPositions(roots, version);
    }
    return {
      project: frozen.project,
      direction: 'review',
      repeat: frozen.repeat ?? 1,
      source,
      rules:
        frozen.rules ??
        Object.fromEntries((expected ?? rows).map((r) => [r.rule, r.domain ?? '审查'])),
      expected,
      conditions: {
        ...frozen.conditions,
        reviewVersion: frozen.version,
        target,
        comparison,
        roots: frozen.roots,
        analyzer: result.analyzer,
        synthetic: frozen.synthetic === true,
      },
      rows,
      extras,
      disputes,
      usage: frozen.usage,
      issues: disputes.map((d) => d.reason),
    };
  }
  assert(result.projects && result.checks, '未校准的纯索引不能计分');
  const entry = frozen.projects.find((p) => p.id === id);
  const project = result.projects.find((p) => p.id === id);
  assert(entry && project, '找不到已封存的匿名交付');
  const { standards, semantic, analyzer } = result.checks;
  const conditions = {
    ...entry.conditions,
    requirements: frozen.requirements,
    start: entry.baseline,
    tools: entry.tools,
    client: entry.client,
    criteria: {
      rubric: standards.rubric,
      sources: standards.sources,
      version: semantic.version,
      locationCheck: semantic.locationCheck,
    },
    analyzer: analyzer.code,
  };
  const rows = project.decisions.map((row, n) => {
    // 自动定位的符号或 CSS 类不能替代跨版本业务责任映射。
    const mapped = entry.mapping?.[row.key ?? 'export-' + n];
    const responsibility = mapped ?? row.responsibility ?? row.name ?? '无导出';
    const locations = row.locations ?? [row.file + (row.line ? ':' + row.line : '')];
    const local = !mapped && ['MOD-08', 'UI-25'].includes(row.rule);
    return {
      ...row,
      responsibility,
      locations,
      ...(local ? { root: entry.digest + '/' + n } : {}),
      required: row.status !== 'NOT_TRIGGERED',
      triggered: row.status !== 'NOT_TRIGGERED' && Boolean(row.line || row.consumers?.length),
    };
  });
  const expected = [...(entry.expected ?? [])];
  for (const name of Object.keys(frozen.expected[id].styles)) {
    if (!project.index.styles.some((s) => s.name === name))
      expected.push({ rule: 'UI-25', responsibility: name });
  }
  return {
    project: 'admin-web',
    direction: 'generation',
    repeat: entry.repetition ?? 1,
    source,
    rules: Object.fromEntries(
      Object.keys(frozen.rubric.rules).map((rule) => [
        rule,
        rule.startsWith('UI-') ? '前端' : '文件与模块',
      ]),
    ),
    conditions,
    rows,
    expected,
    excluded: frozen.rubric.excluded,
    usage: entry.usage,
    issues: [...project.issues, ...result.differences],
  };
}

export function compareBatch(registration) {
  const plan = readSeal(readBatch(registration), 'comparison');
  assert.equal(plan.version, 'source-comparison-v1', '比较登记版本不符');
  assert(
    Array.isArray(plan.baseline) && (plan.candidate === undefined || Array.isArray(plan.candidate)),
    '比较组必须是批次引用数组',
  );
  const result = compare({
    repetitions: plan.repetitions,
    baseline: plan.baseline.map(sample),
    candidate: plan.candidate?.map(sample),
  });
  return { registration, plan: fingerprint(plan), ...result };
}

if (import.meta.main) {
  try {
    const [input, out, ...extra] = process.argv.slice(2);
    assert(input && out && !extra.length, '用法：compare.mjs 比较登记批次 新批次');
    const results = compareBatch(input);
    saveBatch(out, results, comparisonReport(results));
    if (results.blockers.length) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
