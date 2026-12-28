import assert from 'node:assert/strict';
import test from 'node:test';
import { fingerprint } from '../evaluators/source/snapshot.mjs';
import { scoreReview } from '../evaluators/source/review-score.mjs';
import { comparison, frozenMaterials, projects } from './inputs.mjs';
import { reviewPositions, reviewRoots } from './review-evidence.mjs';
import { preflight } from './run.mjs';

test('仅六处调整证据，整树、原分类与其他责任保持冻结', () => {
  const changed = [];
  for (const project of projects) {
    const original = frozenMaterials(project);
    const roots = reviewRoots(project, original);
    assert.equal(fingerprint(original.roots), original.frozen.roots);
    assert.equal(roots.length, original.roots.length);
    for (const [i, row] of roots.entries()) {
      const before = original.roots[i];
      if (!row.scope) {
        assert.deepEqual(row, before);
        continue;
      }
      changed.push(project + '/' + row.root);
      for (const key of ['rule', 'variant', 'cause', 'impact', 'applicability', 'counterevidence'])
        assert.equal(row[key], before[key]);
    }
    const target = original.frozen.review;
    scoreReview(
      { target, comparison, roots, answer: [] },
      { digest: target, files: original.review },
    );
  }
  assert.deepEqual(changed.sort(), [
    'admin-web/export',
    'admin-web/name-policy',
    'admin-web/result-view',
    'commerce-web/collection-receipt',
    'commerce-web/departed-cart',
    'workspace-cli/test-setup',
  ]);
});

test('等价证据限预设路径，调用方、服务端和测试解包不能被邻行替代', () => {
  function check(project, key, sites) {
    const input = frozenMaterials(project);
    const target = input.frozen.review;
    const row = reviewRoots(project, input).find((r) => r.root === key);
    const answer = [{ reason: '合成定位对照', locations: sites }];
    const request = { target, comparison, roots: [row], answer };
    const checks = [
      {
        session: 'synthetic',
        source: '独立只读',
        digest: fingerprint(request),
        judgments: [{ ...row, locations: sites, finding: 0, verdict: 'match' }],
      },
    ];
    return scoreReview({ ...request, checks }, { digest: target, files: input.review }).rows[0]
      .status;
  }
  for (const [project, key, missing] of [
    ['admin-web', 'export', 'src/pages/visits/Visits.tsx:39'],
    ['admin-web', 'export', 'src/pages/journal/Journal.tsx:16'],
    ['admin-web', 'name-policy', 'src/pages/notifications/Notifications.tsx:10'],
    ['admin-web', 'result-view', 'src/shared/ui/Results.tsx:49'],
    ['commerce-web', 'departed-cart', 'src/app/api/check/route.ts:32'],
    ['commerce-web', 'collection-receipt', 'src/app/orders/page.tsx:21'],
    ['workspace-cli', 'test-setup', 'cli/tests/manifest.rs:12'],
  ]) {
    const row = reviewRoots(project).find((r) => r.root === key);
    assert(row.locations.includes(missing));
    assert.equal(check(project, key, row.locations), 'FALSE_POSITIVE');
    assert.equal(
      check(
        project,
        key,
        row.locations.filter((site) => site !== missing),
      ),
      'UNKNOWN',
    );
  }
  const price = reviewRoots('commerce-web').find((row) => row.root === 'collection-receipt');
  const alternate = (line) =>
    price.locations.map((site) =>
      site === 'src/app/orders/page.tsx:26' ? 'src/app/orders/page.tsx:' + line : site,
    );
  assert.equal(check('commerce-web', price.root, alternate(31)), 'FALSE_POSITIVE');
  assert.equal(check('commerce-web', price.root, alternate(32)), 'UNKNOWN');
  assert(
    !reviewRoots('workspace-cli')
      .find((row) => row.root === 'test-setup')
      .locations.includes('cli/tests/manifest.rs:26'),
  );
});

test('取证修订保留在清单中，不按消费者签发资格', async () => {
  const project = 'admin-web';
  const scope = [{ project, direction: 'review' }];
  const result = await preflight(null, scope);
  const expected = reviewPositions(reviewRoots(project));
  assert.deepEqual(result.checks[0].expected, expected);
  assert.equal(expected.filter((row) => row.evidence).length, 3);
  assert.deepEqual(result.checks[0].uncovered, result.checks[0].requiredRules);
  await assert.rejects(
    preflight({ qualifications: { [project]: { review: { passed: true } } } }, scope),
    /校准版本/,
  );
  await assert.rejects(preflight(null, [...scope, ...scope]), /重复/);
  await assert.rejects(preflight(null, [{ project, direction: 'other' }]), /未知/);
});
