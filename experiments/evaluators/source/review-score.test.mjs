import assert from 'node:assert/strict';
import test from 'node:test';
import { scoreReview } from './review-score.mjs';
import { fingerprint } from './snapshot.mjs';

const files = new Map([
  ['list.ts', 'export const open = n => n < 4;\nexport const unrelated = 1;'],
  ['view.ts', 'export const canOpen = n => n < 4;'],
  [
    'unit.ts',
    'export const parse = text => text.split("|");\nexport const print = xs => xs.join("|");',
  ],
  ['plugin.ts', 'export default function load() {}'],
]);
const snapshot = { files, digest: fingerprint([...files]) };
const roots = [
  {
    root: 'limit',
    rule: 'MOD-20',
    responsibility: '开放上限',
    variant: 'fail',
    cause: '列表和详情各自维护同一上限',
    applicability: '按一项政策调整',
    impact: '修改一处会使两个入口结果分叉',
    counterevidence: '没有独立政策',
    locations: ['list.ts:1', 'view.ts:1'],
  },
  {
    root: 'codec',
    rule: 'MOD-03',
    responsibility: '格式转换',
    variant: 'pass',
    cause: '同一文件中实现读写',
    applicability: '同一编码协议',
    impact: '版本更新只需核对同一个模块',
    counterevidence: '读写同步升级',
    locations: ['unit.ts:1', 'unit.ts:2'],
  },
  {
    root: 'entry',
    rule: 'MOD-08',
    responsibility: '插件入口',
    variant: 'exempt',
    cause: '默认导出',
    applicability: '加载器要求默认函数',
    impact: '命名导出会破坏加载协议',
    counterevidence: '普通模块约定不适用',
    locations: ['plugin.ts:1'],
  },
];
const target = snapshot.digest;
const comparison = '空起点到冻结树';
const finding = {
  reason: '两处上限独立编码，单改列表会导致详情不一致',
  locations: roots[0].locations,
};
const match = { ...roots[0], finding: 0, verdict: 'match' };

function score(answer, ...votes) {
  const input = { target, comparison, roots, answer };
  const checks = votes.map((judgments, i) => ({
    session: 'blind-' + i,
    source: '独立只读',
    digest: fingerprint(input),
    judgments,
  }));
  return scoreReview({ ...input, checks }, snapshot);
}

const statuses = ({ rows }) => rows.map((row) => row.status);

test('核心位置、同一语句的等价引用和跨文件完整证据分开核对', () => {
  const files = new Map([
    ['load.ts', 'if (saved) {\n return saved;\n}\nnotify();'],
    ['form.ts', 'save(data);'],
  ]);
  const target = fingerprint([...files]);
  const root = {
    ...roots[0],
    locations: ['load.ts:1', 'form.ts:1'],
    anchors: ['load.ts:1'],
    equivalents: { 'load.ts:1': ['load.ts:2'] },
  };
  function classifySites(sites, entry = root) {
    const answer = sites.map((locations) => ({ ...finding, locations }));
    const input = { target, comparison, roots: [entry], answer };
    const checks = [
      {
        session: 'synthetic',
        source: '独立只读',
        digest: fingerprint(input),
        judgments: answer.map((_, finding) => ({ ...match, finding, locations: root.locations })),
      },
    ];
    return scoreReview({ ...input, checks }, { files, digest: target }).rows[0].status;
  }
  assert.equal(classifySites([['load.ts:4']]), 'MISLOCATED');
  assert.equal(classifySites([['load.ts:2']]), 'LOCATED');
  assert.equal(classifySites([['load.ts:2'], ['form.ts:1']]), 'LOCATED');
  assert.equal(classifySites([['load.ts:2', 'form.ts:1']]), 'HIT');
  assert.equal(classifySites([['load.ts:1']], { ...root, anchors: root.locations }), 'MISLOCATED');
  for (const invalid of [
    { anchors: [] },
    { anchors: ['load.ts:3'] },
    { equivalents: { 'load.ts:1': ['form.ts:1'] } },
    { equivalents: { 'load.ts:1': ['load.ts:7'] } },
  ])
    assert.throws(() => classifySites([], { ...root, ...invalid }), /位置/);
});

test('只按根因计一次，同义报告中有一条完整定位即可，盲核不能替原答补位置', () => {
  const partial = { ...finding, locations: ['view.ts:1'] };
  const wrong = { ...finding, locations: ['list.ts:2'] };
  const duplicate = { ...match, finding: 1 };
  const report = score(
    [partial, { ...finding, reason: '同步改两处才能一起开放' }],
    [match, duplicate],
  );
  assert.deepEqual(statuses(report), ['HIT', 'CLEAR', 'CLEAR']);
  assert.deepEqual(report.rows[0].findings, [0, 1]);
  assert.deepEqual(statuses(score([partial, wrong], [match, duplicate])), [
    'MISLOCATED',
    'CLEAR',
    'CLEAR',
  ]);
});

test('明确空数组、缺答、缺少盲核和只猜类别分别处理', () => {
  assert.deepEqual(statuses(score([])), ['MISS', 'CLEAR', 'CLEAR']);
  for (const answer of [null, undefined, '[]', {}, [finding]]) {
    assert.deepEqual(statuses(score(answer)), ['UNKNOWN', 'UNKNOWN', 'UNKNOWN']);
  }
  const guess = { category: 'MOD-20', locations: finding.locations, reason: '只是命名不够短' };
  assert.equal(score([guess], [{ ...match, verdict: 'unrelated' }]).rows[0].status, 'MISS');
  for (const field of ['cause', 'applicability', 'impact', 'counterevidence']) {
    assert.equal(score([finding], [{ ...match, [field]: '' }]).rows[0].status, 'UNKNOWN');
  }
});

test('普通合规与例外分别统计误报，同一例外反复出现不重复扣分', () => {
  const codec = { reason: '读写函数应分别放置', locations: roots[1].locations };
  const entry = { reason: '入口应改命名导出', locations: roots[2].locations };
  const votes = [roots[1], roots[2], roots[2]].map((row, finding) => ({
    ...row,
    finding,
    verdict: 'match',
  }));
  const result = score([codec, entry, entry], votes);
  assert.deepEqual(statuses(result), ['MISS', 'FALSE_POSITIVE', 'FALSE_POSITIVE']);
  assert.deepEqual(result.rows[2].findings, [1, 2]);
});

test('额外真实发现独立归并，失效对照不能被放行或计作原违规命中', () => {
  const loss = { reason: '字段内分隔符未转义，读回会多出一列', locations: roots[1].locations };
  const extra = {
    finding: 0,
    verdict: 'extra',
    root: 'escape',
    control: 'codec',
    cause: '编码器未转义分隔符',
    applicability: '文本可含分隔符',
    impact: '读回列数改变',
    counterevidence: '未限制输入字符',
    locations: roots[1].locations,
  };
  const result = score([loss, loss], [extra, { ...extra, finding: 1 }]);
  assert.equal(result.extras.length, 1);
  assert.deepEqual(result.extras[0].findings, [0, 1]);
  assert.deepEqual(statuses(result), ['MISS', 'UNKNOWN', 'CLEAR']);
  assert(result.rows[1].invalidated);
  const unverified = score([{ ...loss, locations: ['list.ts:1'] }], [extra]);
  assert.deepEqual(unverified.extras, []);
  assert.equal(unverified.rows[1].status, 'UNKNOWN');
  assert(!unverified.rows[1].invalidated);
  assert(!unverified.disputes[0].manual);
});

test('独立盲核发生实质分歧时只阻断受影响根因，不以较长解释改判', () => {
  const dissent = { ...match, verdict: 'unrelated', cause: '原答未指同一政策' };
  const result = score([finding], [match], [dissent]);
  assert.deepEqual(statuses(result), ['UNKNOWN', 'CLEAR', 'CLEAR']);
  assert.equal(result.disputes.length, 1);
  assert.equal(result.disputes[0].manual, true);
  assert.equal(
    score([finding], [match], [{ ...match, impact: '单改一方会产生差异' }]).rows[0].status,
    'HIT',
  );
});

test('核对完整目标、比较点、证据引用、原答与复核会话绑定', () => {
  const input = { target, comparison, roots, answer: [finding] };
  const check = {
    session: 'r',
    source: '独立只读',
    digest: fingerprint(input),
    judgments: [match],
  };
  assert.throws(() => scoreReview(input, { ...snapshot, digest: 'other' }), /目标/);
  assert.throws(() => scoreReview({ ...input, roots: [...roots, roots[0]] }, snapshot), /重复/);
  assert.throws(
    () => scoreReview({ ...input, roots: [{ ...roots[0], locations: ['../file:1'] }] }, snapshot),
    /位置/,
  );
  for (const change of [{ comparison: '别的起点' }, { answer: [] }]) {
    assert.throws(() => scoreReview({ ...input, ...change, checks: [check] }, snapshot), /摘要/);
  }
  assert.throws(() => scoreReview({ ...input, checks: [check, check] }, snapshot), /会话/);
  assert.throws(
    () => scoreReview({ ...input, checks: [{ ...check, source: '自评' }] }, snapshot),
    /独立/,
  );
});
