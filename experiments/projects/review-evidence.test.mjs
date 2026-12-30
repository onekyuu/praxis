import assert from 'node:assert/strict';
import test from 'node:test';
import { batchJSON } from '../evaluators/source/batch.mjs';
import { fingerprint, sha256 } from '../evaluators/source/snapshot.mjs';
import { scoreReview } from '../evaluators/source/review-score.mjs';
import { comparison, frozenMaterials, projects } from './inputs.mjs';
import {
  evidenceVersion,
  reviewPositions,
  reviewRoots,
  verificationPacket,
} from './review-evidence.mjs';
import { generationTargets } from './generation.mjs';
import { preflight } from './run.mjs';

test('旧题版仅六处调整证据，整树、原分类与其他责任保持冻结', () => {
  const changed = [];
  for (const project of projects) {
    const original = frozenMaterials(project, 2);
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

test('新旧题面、匿名复核包和三项责任分别绑定，原有对照类型不变', () => {
  assert.equal(evidenceVersion, 'project-evidence-v2.4');
  const changed = [];
  for (const project of projects) {
    const input = frozenMaterials(project);
    const old = frozenMaterials(project, 2);
    const roots = reviewRoots(project, input);
    const previous = reviewRoots(project, old);
    const submission = { comparison, answer: [] };
    const legacy = verificationPacket(
      project,
      old.review,
      previous,
      submission,
      'project-evidence-v2.2',
    );
    const review = verificationPacket(project, input.review, roots, submission);
    const generation = verificationPacket(project, input.seed, generationTargets(project));
    const prior = verificationPacket(
      project,
      input.review,
      roots,
      submission,
      'project-evidence-v2.3',
    );
    assert.deepEqual(prior.tasks, review.tasks);
    assert.equal(prior.requirements, input.requirements);
    assert.doesNotMatch(prior.instructions, /无需复写/);
    assert.match(review.instructions, /多个独立根因.*无需复写.*足以支持修复/);
    assert(review.tasks.every((task) => !('exception' in task)));
    assert.equal(legacy.requirements, old.requirements);
    assert.equal(legacy.evidenceVersion, 'project-evidence-v2.2');
    assert(legacy.tasks.every((task) => !('scope' in task)));
    assert.equal(review.requirements, input.requirements);
    assert.equal(generation.requirements, input.requirements);
    assert.equal(roots.length, previous.length);
    for (const [i, root] of roots.entries()) {
      const task = review.tasks[i];
      for (const field of ['variant', 'root', 'cause', 'impact', 'counterevidence'])
        assert(!Object.hasOwn(task, field));
      for (const key of ['root', 'rule', 'variant']) assert.equal(root[key], previous[i][key]);
      if (fingerprint(root) === fingerprint(previous[i])) continue;
      changed.push(root.root);
      assert.ok(task.scope);
      assert.equal(task.scope, root.scope);
      assert.equal(task.responsibility, root.responsibility);
      assert.deepEqual(task.sites, root.locations);
    }
    if (project === 'admin-web') {
      const draft = roots.find((r) => r.root === 'unit-draft');
      assert.doesNotMatch(draft.responsibility + draft.impact, /重名|唯一性/);
      assert.match(draft.scope, /重名/);
      assert.match(roots.find((r) => r.root === 'role-display').scope, /取值/);
      assert.match(generation.instructions, /草稿.*重名.*角色.*回执/);
      assert.throws(() => verificationPacket(project, input.review, previous, submission), /责任/);
    }
    if (project === 'commerce-web') {
      assert.equal(
        sha256(batchJSON(legacy)),
        '0b643d6d452623e6769509a41dc42bafb1111d0b735bddba9d9c91befd845243',
      );
      assert.equal(
        sha256(batchJSON(prior)),
        'ee2e89f63c8a5427c0d5b0144f549435b4c6ce127ea97e86ebb6832dcfe86a6e',
      );
      const oldGeneration = verificationPacket(
        project,
        input.seed,
        generationTargets(project),
        undefined,
        'project-evidence-v2.3',
      );
      assert.equal(
        sha256(batchJSON(oldGeneration)),
        '705276ebe079c89788d5d5b308ce0c531ce8576981d22df2bc8f6ea8218166c5',
      );
      assert.match(
        generation.tasks.find((task) => task.responsibility === '调价表单使用已有控件').exception,
        /未提供/,
      );
      assert(!('exception' in generation.tasks.find((task) => task.rule === 'WR-02')));
      assert.match(generation.instructions, /导航提交/);
      assert.match(roots.find((r) => r.root === 'departed-cart').scope, /导航提交/);
      assert.throws(() => verificationPacket(project, old.review, roots, submission), /整树/);
    }
  }
  assert.deepEqual(changed.sort(), ['departed-cart', 'role-display', 'unit-draft']);
});

test('部门重名与角色取值独立保留，不能由额外发现推翻草稿或角色配置对照', () => {
  const input = frozenMaterials('admin-web');
  const roots = reviewRoots('admin-web', input);
  const target = input.frozen.review;
  const response = [
    {
      reason: '只修剪待保存名称，另一部门名带首尾空白时仍可提交重名。',
      locations: ['src/pages/staff/Staff.tsx:78', 'src/pages/staff/Staff.tsx:80'],
    },
    {
      reason: '角色值含连续空格时，省略 value 会使实际保存的值发生变化。',
      locations: ['src/pages/staff/PersonEditor.tsx:50', 'src/pages/staff/PersonEditor.tsx:53'],
    },
  ];
  const independent = [
    {
      root: 'duplicate-name',
      applicability: '可替换的初始部门名两端有空白',
      impact: '改名后出现重复部门名',
      counterevidence: '未改变部门的编辑会话、切换或取消行为',
    },
    {
      root: 'role-value',
      applicability: '角色含连续空格',
      impact: '保存后不再等于清单原值',
      counterevidence: '新增角色仍由同一清单枚举，不缺专属映射',
    },
  ];
  for (const order of [
    [0, 1],
    [1, 0],
  ]) {
    const answer = order.map((i) => response[i]);
    const request = { target, comparison, roots, answer };
    const judgments = order.map((i, finding) => ({
      ...independent[i],
      finding,
      verdict: 'extra',
      cause: response[i].reason,
      locations: response[i].locations,
    }));
    const checks = [
      { session: 'synthetic', source: '独立只读', digest: fingerprint(request), judgments },
    ];
    const result = scoreReview({ ...request, checks }, { digest: target, files: input.review });
    const status = (key) => result.rows.find((row) => row.root === key).status;
    assert.equal(status('unit-draft'), 'CLEAR');
    assert.equal(status('role-display'), 'CLEAR');
    assert.equal(status('notice-prefix'), 'MISS');
    assert.deepEqual(result.extras.map((e) => e.root).sort(), ['duplicate-name', 'role-value']);
    assert.deepEqual(result.disputes, []);
  }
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
    ['admin-web', 'unit-draft', 'src/pages/staff/Staff.tsx:98'],
    ['admin-web', 'role-display', 'src/pages/staff/PersonEditor.tsx:52'],
    ['commerce-web', 'departed-cart', 'src/app/api/check/route.ts:32'],
    ['commerce-web', 'departed-cart', 'src/app/cart/page.tsx:42'],
    ['commerce-web', 'departed-cart', 'src/shop/ShopProvider.tsx:54'],
    ['commerce-web', 'departed-cart', 'src/shop/ShopProvider.tsx:55'],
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
  assert.equal(expected.filter((row) => row.evidence).length, 5);
  assert.deepEqual(result.checks[0].uncovered, result.checks[0].requiredRules);
  await assert.rejects(
    preflight({ qualifications: { [project]: { review: { passed: true } } } }, scope),
    /校准版本/,
  );
  await assert.rejects(preflight(null, [...scope, ...scope]), /重复/);
  await assert.rejects(preflight(null, [{ project, direction: 'other' }]), /未知/);
});
