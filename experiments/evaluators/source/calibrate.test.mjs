import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';
import { calibrate } from './calibrate.mjs';
import { prepareReviews, reviewControls } from './controls.mjs';
import { importOpinions, projectPackets, reconcile, verifyReviews } from './reviews.mjs';
import { fingerprint } from './snapshot.mjs';

test('离线两次得到相同程序原判，无授权不生成独立请求，不发起外部调用', () => {
  const result = calibrate();
  assert.deepEqual(calibrate(), result);
  assert.deepEqual(
    result.program.rows.map((row) => row.first),
    ['PASS', 'PASS', 'FAIL', 'EXEMPT', 'UNKNOWN', 'NOT_TRIGGERED'],
  );
  assert(result.program.passed);
  assert(!result.semantic.passed);
  assert.throws(() => prepareReviews(0), /未授权/);
  const command = spawnSync(
    process.execPath,
    [join(import.meta.dirname, 'calibrate.mjs'), '2026-01-01-001', '--live'],
    { encoding: 'utf8' },
  );
  assert.equal(command.status, 2);
  assert.match(command.stderr, /禁止自动调用/);
});

test('匿名合成对照独立换名逆序，漏答、漏位置、泄露、伪造、换序变化或缺授权均停判', () => {
  const { requests, expected } = reviewControls();
  const sources = (request) => request.samples.map((sample) => sample.sources);
  assert.deepEqual(sources(requests[0]), sources(requests[1]).reverse());
  const ids = requests.flatMap((r) => r.samples.map((s) => s.id));
  assert.equal(new Set(ids).size, 34);
  const registration = { authorization: 2, mode: '独立只读' };
  // 此处模拟封存输入，只验证门禁，真实校准单独执行。
  const rounds = requests.map((request, i) => ({
    session: 'r' + i,
    digest: fingerprint(request),
    answers: request.samples.map(({ id }) => ({
      id,
      ...structuredClone(expected[id]),
      impact: '检查数据转换及使用职责',
      exception: '检查加载契约',
    })),
  }));
  const check = (input) => verifyReviews(requests, input, expected, registration);
  const seal = { source: '独立只读', rounds };
  assert.deepEqual(check(seal).differences, []);
  const partial = structuredClone(seal);
  partial.rounds[1].answers.find((a) => a.rule === 'UI-25').status = 'FAIL';
  assert.equal(check(partial).rules['UI-25'].passed, false);
  assert.equal(check(partial).rules['MOD-33'].passed, true);
  assert.equal(check(partial).rules['MOD-03'].passed, true);
  const inline = structuredClone(seal);
  const csv = inline.rounds[1].answers.filter((a) => a.rule === 'MOD-33');
  const duplicate = csv.find(
    (a) =>
      a.status === 'FAIL' &&
      requests[1].samples.find((s) => s.id === a.id).sources['use.ts'].includes('.replaceAll'),
  );
  duplicate.locations.push('use.ts:1');
  assert(check(inline).passed);
  duplicate.locations.push('read.ts:1');
  assert(!check(inline).rules['MOD-33'].passed);
  duplicate.locations = ['use.ts:1'];
  assert(!check(inline).rules['MOD-33'].passed);
  assert(!verifyReviews(requests, seal, expected).passed);
  for (const change of [
    (s) => s.rounds.pop(),
    (s) => s.rounds[1].answers.pop(),
    (s) => s.rounds[1].answers[0].consumers.pop(),
    (s) => s.rounds[1].answers[0].locations.push('../leak:1'),
    (s) => {
      s.rounds[1].answers[0].impact = 'A 组提交';
    },
    (s) => {
      s.rounds[1].answers[0].status = 'FAIL';
    },
    (s) => {
      s.rounds[1].digest = s.rounds[0].digest;
    },
    (s) => {
      s.rounds[1].session = s.rounds[0].session;
    },
    (s) => {
      s.source = '模拟';
    },
  ]) {
    const invalid = structuredClone(seal);
    change(invalid);
    assert.equal(check(invalid).passed, false, String(change));
  }
});

test('按维度隔离生成材料，带身份的源码拒绝复核，未校准意见保留原答不计分', () => {
  const sources = new Map([
    ['README.md', '自评'],
    ['x.ts', 'export const group = 1;\nuse(group);'],
  ]);
  const target = { key: 'download', rule: 'MOD-03', locations: ['x.ts:1'], consumers: ['x.ts:2'] };
  const packets = projectPackets('q2n3', sources, '核对职责', [target]);
  assert.deepEqual(
    packets.map((p) => p.dimension),
    ['文件与模块', '前端'],
  );
  assert(!JSON.stringify(packets).includes('自评'));
  const digest = fingerprint(packets[0]);
  const answer = {
    id: 'q2n3',
    keys: ['download'],
    rule: 'MOD-03',
    status: 'PASS',
    locations: ['x.ts:1'],
    consumers: ['x.ts:2'],
    impact: '读取同项规则',
    exception: '未见独立职责',
  };
  const sealed = [{ digest, source: '独立只读', session: 'one', answers: [answer] }];
  assert.throws(() => importOpinions(packets, sealed, [], {}), /授权/);
  const [review] = importOpinions(packets, sealed, [digest], { semantic: { rules: {} } });
  assert.equal(review.status, 'UNKNOWN');
  assert.equal(review.answer.status, 'PASS');
  const valid = { semantic: { rules: { 'MOD-03': { passed: true } } } };
  const project = {
    id: answer.id,
    repeat: { stable: true },
    csv: { pages: [{ calls: [{}] }] },
    decisions: [{ ...target, program: { status: 'UNKNOWN', reason: '程序事实' } }],
  };
  const row = project.decisions[0];
  const accepted = importOpinions(packets, sealed, [digest], valid);
  reconcile(project, accepted);
  assert.equal(row.status, 'PASS');
  assert.equal(row.program.status, 'UNKNOWN');
  assert.deepEqual(row.reviewIds, [0]);
  reconcile(project, [...accepted, { ...accepted[0], status: 'FAIL' }]);
  assert.equal(row.status, 'UNKNOWN');
  assert.match(row.reason, /冲突/);
  reconcile(project, []);
  assert.match(row.reason, /缺少/);
  const wrong = structuredClone(sealed);
  wrong[0].answers[0].consumers = ['x.ts:1'];
  reconcile(project, importOpinions(packets, wrong, [digest], valid));
  assert.equal(row.status, 'UNKNOWN');
  assert.match(row.reason, /消费/);
  wrong[0].answers[0].keys = ['other'];
  assert.throws(() => importOpinions(packets, wrong, [digest], valid), /目标/);
  project.repeat.stable = false;
  reconcile(project, accepted);
  assert.equal(row.status, 'UNKNOWN');
  sources.set('bad.ts', '// Codex 生成，自评通过');
  assert.throws(() => projectPackets('q2n3', sources, '核对职责'), /身份/);
});
