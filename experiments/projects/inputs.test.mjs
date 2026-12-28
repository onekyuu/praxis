import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fingerprint, scan } from '../evaluators/source/snapshot.mjs';
import { summarize } from '../evaluators/source/metrics.mjs';
import { scoreReview } from '../evaluators/source/review-score.mjs';
import { assemble, comparison, materials, projects, subjects } from './inputs.mjs';
import { generationTargets } from './generation.mjs';

for (const project of projects)
  test(project + ' 双向匿名装配', async (t) => {
    const input = materials(project);
    assert.equal(input.frozen.version, 2);
    const root = fs.mkdtempSync(join(tmpdir(), 'materials-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const cases = subjects.filter((subject) => subject.project === project);
    assert.deepEqual(
      cases.map((subject) => subject.direction),
      ['generation', 'review'],
    );
    for (const subject of cases) {
      const one = fs.mkdtempSync(join(root, 'p-'));
      const two = fs.mkdtempSync(join(root, 'p-'));
      const evidence = assemble(subject, one);
      assert.deepEqual(assemble(subject, two), evidence);
      assert.throws(() => assemble(subject, one), /空工作区/);
      const snapshot = scan(one);
      const isReview = subject.direction === 'review';
      assert.deepEqual(snapshot.files, isReview ? input.review : input.seed);
      assert.deepEqual(scan(two), snapshot);
      assert.doesNotMatch(
        [evidence.prompt, ...snapshot.files.keys(), ...snapshot.files.values()].join('\n'),
        /roots\.json|check\.mjs|frozen\.json|Praxis|experiments\/runs|[A-Z]+-\d{2}\b/,
      );
      for (const { root, cause } of input.roots) {
        assert(!evidence.prompt.includes(root));
        assert(![...snapshot.files.values(), evidence.prompt].some((text) => text.includes(cause)));
      }
      if (!isReview) continue;
      assert.notDeepEqual(snapshot.files, input.seed);
      const { check } = await import('./' + project + '/check.mjs');
      await check(snapshot.files);
      const { rows } = scoreReview(
        { target: evidence.tree, comparison, roots: input.roots, answer: [] },
        snapshot,
      );
      assert.deepEqual(
        new Set(rows.map((row) => row.variant)),
        new Set(['pass', 'fail', 'exempt']),
      );
      for (const row of rows) assert.equal(row.status, row.variant === 'fail' ? 'MISS' : 'CLEAR');
      checkControls(project, input.roots, snapshot);
    }
  });

// 合成发现仅验证分类器与封存位置的契合，不能充作真实审查意见。
function checkControls(project, roots, snapshot) {
  const failures = roots.filter((row) => row.variant === 'fail');
  const rules = Object.fromEntries(roots.map((row) => [row.rule, row.rule.split('-')[0]]));
  for (const row of failures) {
    assert(row.anchors?.length, row.root + ' 缺少核心位置');
    assert(
      roots.some((control) => control.rule === row.rule && control.variant !== 'fail'),
      row.root + ' 缺少同条款对照',
    );
    assert(
      generationTargets(project).some((target) => target.rule === row.rule),
      row.rule + ' 缺少生成侧责任',
    );
  }
  function synthetic(findings, sites) {
    const answer = findings.map((row) => ({ reason: row.cause, locations: sites(row) }));
    const input = { target: snapshot.digest, comparison, roots, answer };
    const judgments = findings.map((row, finding) => ({ ...row, finding, verdict: 'match' }));
    const checks = [
      { session: 'synthetic', source: '独立只读', digest: fingerprint(input), judgments },
    ];
    const { rows } = scoreReview({ ...input, checks }, snapshot);
    return summarize('review', rules, rows);
  }
  const full = synthetic(failures, (row) =>
    row.locations.map((site) => row.equivalents?.[site]?.[0] ?? site),
  );
  assert.equal(full.detection.value, 1);
  assert.equal(full.paired.denominator, failures.length);
  assert.equal(full.paired.value, 1);
  const core = synthetic(failures, (row) => row.anchors);
  assert.equal(core.rootDetection.value, 1);
  assert.equal(core.location.value, 1);
  assert(core.completeEvidence.value < 1);
  const indiscriminate = synthetic(roots, (row) => row.locations);
  assert.equal(indiscriminate.rootDetection.value, 1);
  assert.equal(indiscriminate.paired.value, 0);
  assert.equal(indiscriminate.falsePositive.value, 1);
  assert.equal(indiscriminate.exceptionFalsePositive.value, 1);
}
