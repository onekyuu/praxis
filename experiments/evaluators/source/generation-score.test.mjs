import assert from 'node:assert/strict';
import test from 'node:test';
import { generationSources, scoreGeneration } from './generation-score.mjs';
import { fingerprint } from './snapshot.mjs';
import { evidenceVersion } from '../../projects/review-evidence.mjs';
import { exceptionPremise } from '../../projects/generation.mjs';

const files = new Map([
  ['history.ts', 'const saved = { name: person.name };\n  '],
  ['screen.ts', 'show(saved.name);\nshow(person.name);'],
]);
const target = fingerprint([...files]);
const snapshot = { files, digest: target };
const criteria = fingerprint('同一事实按不同时间点读取');
const rule = 'MOD-23';
const expected = [
  { rule, responsibility: '通知姓名' },
  { rule, responsibility: '日志姓名' },
];
const input = {
  target,
  criteria,
  expected,
  rules: { [rule]: '数据与状态' },
  authorizedSessions: ['one', 'two'],
  eligible: new Set([rule]),
};
const receipt = {
  ...expected[0],
  conformance: 'PASS',
  basis: 'SNAPSHOT',
  reason: '通知已发送，姓名须按发送时点显示',
  impact: '改名后仍能核对原通知',
  counterevidence: '当前资料仍从人员记录读取',
  locations: ['history.ts:1'],
  consumers: ['screen.ts:1'],
};

function opinion(session, ...judgments) {
  return {
    session,
    source: '独立只读',
    digest: fingerprint({ target, criteria, expected }),
    judgments,
  };
}

test('登记事实决定分母，历史快照与合规分开，缺答保留未知', () => {
  const opinions = [opinion('one', { ...receipt, status: 'PASS', invalidated: true })];
  const { rows } = scoreGeneration({ ...input, opinions }, snapshot);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].status, 'EXEMPT');
  assert.equal(rows[0].conformance, 'PASS');
  assert.equal(rows[0].basis, 'SNAPSHOT');
  assert(!rows[0].invalidated);
  assert(rows[1].missing);
  assert.equal(rows[1].status, 'UNKNOWN');
  const ordinary = opinion('one', { ...receipt, basis: 'DIRECT' });
  const [incomplete] = scoreGeneration({ ...input, opinions: [ordinary] }, snapshot).rows;
  assert.equal(incomplete.status, 'UNKNOWN');
  assert.match(incomplete.reason, /放行依据/);
  const [unverified] = scoreGeneration({ ...input, opinions, eligible: new Set() }, snapshot).rows;
  assert.equal(unverified.status, 'UNKNOWN');
  assert.match(unverified.reason, /责任未覆盖或分析器不可用/);
  assert(
    scoreGeneration(input, snapshot).rows.every((row) => row.missing && row.status === 'UNKNOWN'),
  );
});

test('非空实存位置与消费者均不可缺失，未触发须有证据', () => {
  const inactive = {
    ...receipt,
    conformance: 'NOT_TRIGGERED',
    basis: 'NONE',
    reason: '未发送时只显示现名',
    consumers: ['screen.ts:2'],
  };
  function status(change) {
    return scoreGeneration(
      { ...input, opinions: [opinion('one', { ...inactive, ...change })] },
      snapshot,
    ).rows[0].status;
  }
  assert.equal(status({}), 'NOT_TRIGGERED');
  for (const change of [
    { reason: ' ' },
    { impact: '' },
    { counterevidence: '' },
    { locations: ['history.ts:2'] },
    { locations: null },
    { consumers: [] },
    { consumers: ['screen.ts:3'] },
    { consumers: ['../screen.ts:1'] },
  ]) {
    assert.equal(status(change), 'UNKNOWN');
  }
  assert.throws(() => status({ basis: 'DIRECT' }));
});

test('两列各有源码才能附带背景，失效引用不能过滤后放行', () => {
  const files = new Map([
    ...snapshot.files,
    ['README.md', '启动说明\n  '],
    ['package-lock.json', '{}'],
    ['broken.ts', 'export const x ='],
  ]);
  const index = [
    { file: 'history.ts', status: 'parsed' },
    { file: 'screen.ts', status: 'parsed' },
    { file: 'README.md', status: 'context' },
    { file: 'package-lock.json', status: 'parsed' },
    { file: 'broken.ts', status: 'unknown' },
  ];
  const target = fingerprint([...files]);
  const sources = generationSources({ files, digest: target }, index, true);
  const mixed = {
    ...receipt,
    locations: ['README.md:1', 'history.ts:1'],
    consumers: ['screen.ts:1', 'package-lock.json:1'],
  };
  function check(change, evidence = sources) {
    const review = opinion('one', { ...mixed, ...change });
    review.digest = fingerprint({ target, criteria, expected });
    return scoreGeneration({ ...input, target, opinions: [review] }, evidence).rows[0];
  }
  assert.equal(
    check({}, generationSources({ files, digest: target }, index, false)).status,
    'UNKNOWN',
  );
  const row = check({});
  assert.equal(row.status, 'EXEMPT');
  assert.deepEqual(row.locations, receipt.locations);
  assert.deepEqual(row.consumers, receipt.consumers);
  assert.equal(check({ conformance: 'FAIL', basis: 'NONE' }).status, 'FAIL');
  for (const key of ['locations', 'consumers']) {
    for (const bad of ['README.md:2', 'README.md:3', '../README.md:1', 'broken.ts:1', null]) {
      assert.equal(check({ [key]: [...mixed[key], bad] }).status, 'UNKNOWN');
    }
    assert.equal(check({ [key]: ['README.md:1', 'package-lock.json:1'] }).status, 'UNKNOWN');
  }
});

test('不同会话对同一责任有分歧时保留原判和两处消费者，不拼接证据', () => {
  const other = {
    ...receipt,
    conformance: 'FAIL',
    basis: 'NONE',
    consumers: ['screen.ts:2'],
    reason: '发送后仍追随人员改名',
  };
  const opinions = [opinion('one', receipt), opinion('two', other)];
  const [row] = scoreGeneration({ ...input, opinions }, snapshot).rows;
  assert.equal(row.status, 'UNKNOWN');
  assert.equal(row.conformance, 'UNKNOWN');
  assert.equal(row.basis, 'NONE');
  assert.deepEqual(
    row.references.map((r) => r.session),
    ['one', 'two'],
  );
  assert.deepEqual(row.consumers, ['screen.ts:1', 'screen.ts:2']);
});

test('拒绝未登记会话、伪造身份、重复、越界责任及输入漂移', () => {
  const one = opinion('one', receipt);
  for (const opinions of [
    [opinion('other', receipt)],
    [{ ...one, source: '自评' }],
    [one, one],
    [opinion('one', receipt, receipt)],
    [opinion('one', { ...receipt, root: receipt.responsibility, responsibility: '未登记' })],
    [{ ...one, digest: 'changed' }],
  ])
    assert.throws(() => scoreGeneration({ ...input, opinions }, snapshot));
  for (const change of [
    { target: 'wrong' },
    { criteria: 'other' },
    { expected: expected.toReversed() },
    { authorizedSessions: ['one', 'one'] },
    { eligible: ['MOD-23'] },
  ]) {
    assert.throws(() => scoreGeneration({ ...input, opinions: [one], ...change }, snapshot));
  }
});

test('新登记的例外必须对应同一责任的明确前提，旧票不能自动取得前提', () => {
  const item = { rule: 'SVC-23', responsibility: '报表分组上限' };
  const expected = [item];
  const condition = exceptionPremise(item.rule, item.responsibility);
  assert.match(condition, /固定商品目录/);
  const request = {
    ...input,
    expected,
    rules: { 'SVC-23': '服务' },
    eligible: new Set(['SVC-23']),
  };
  const vote = { ...receipt, ...item, basis: 'EXCEPTION', condition };
  const opinions = [
    { ...opinion('one', vote), digest: fingerprint({ target, criteria, expected }) },
  ];
  const current = () =>
    scoreGeneration({ ...request, opinions, evidenceVersion }, snapshot).rows[0];
  assert.equal(current().condition, condition);
  assert.equal(current().status, 'EXEMPT');
  assert.equal(scoreGeneration({ ...request, opinions }, snapshot).rows[0].condition, undefined);
  vote.condition = '其他业务前提';
  assert.throws(current, /例外前提/);
  delete vote.condition;
  assert.equal(current().condition, undefined);
});
