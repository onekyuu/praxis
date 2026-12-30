import assert from 'node:assert/strict';
import test from 'node:test';
import { evidenceVersion } from '../../projects/review-evidence.mjs';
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
  ['loader.ts', "import { load } from './plugin';\nload();"],
  ['uv.lock', 'requires-python = "==3.14.*"'],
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

test('复核解释只抄结论时，不能据此排除任何预设责任', () => {
  const input = { target, comparison, roots, answer: [finding] };
  for (const verdict of ['unrelated', 'extra']) {
    const vote = {
      finding: 0,
      verdict,
      root: '-',
      locations: finding.locations,
      cause: verdict,
      applicability: verdict,
      impact: verdict,
      counterevidence: verdict,
    };
    const checks = [
      { session: 'blind', source: '独立只读', digest: fingerprint(input), judgments: [vote] },
    ];
    assert.deepEqual(statuses(scoreReview({ ...input, checks, evidenceVersion }, snapshot)), [
      'UNKNOWN',
      'UNKNOWN',
      'UNKNOWN',
    ]);
  }
});

test('新版同场双根分别核原答位置，无需复写，旧版仍拒绝重复票和缺位', () => {
  const second = { ...roots[1], variant: 'fail', anchors: ['unit.ts:1'] };
  const input = {
    target,
    comparison,
    roots: [roots[0], second],
    answer: [
      { reason: '上限重复且读写协议不一致', locations: [...finding.locations, 'unit.ts:1'] },
    ],
  };
  const firstVote = { ...match, locations: [] };
  const secondVote = { ...second, finding: 0, verdict: 'match', sufficient: true };
  const checks = (judgments, session = 'a') => ({
    source: '独立只读',
    session,
    digest: fingerprint(input),
    judgments,
  });
  const current = (...votes) => scoreReview({ ...input, evidenceVersion, checks: votes }, snapshot);
  const both = checks([firstVote, secondVote]);
  const result = current(both);
  assert.deepEqual(statuses(result), ['HIT', 'LOCATED']);
  assert.equal(result.rows[0].sufficient, undefined);
  assert.equal(result.rows[1].sufficient, true);
  assert.deepEqual(
    result.rows.map((r) => r.findings),
    [[0], [0]],
  );
  assert.equal(result.checks.length, 1);
  assert.deepEqual(statuses(current(both, checks([secondVote, firstVote], 'b'))), [
    'HIT',
    'LOCATED',
  ]);
  assert.deepEqual(statuses(current(both, checks([firstVote], 'b'))), ['HIT', 'UNKNOWN']);
  const dissent = checks([firstVote, { ...secondVote, sufficient: false }], 'b');
  assert.notEqual(current(both, dissent).rows[1].sufficient, true);
  const joint = [firstVote, secondVote].map(({ root }) => ({
    ...firstVote,
    root,
    cause: '上限重复且读写协议不一致',
    impact: '列表分叉且编码不能往返',
  }));
  assert.deepEqual(statuses(current(checks(joint))), ['HIT', 'LOCATED']);
  assert.deepEqual(statuses(current(both, checks([], 'b'))), ['UNKNOWN', 'UNKNOWN']);
  const uncertain = checks([{ ...firstVote, verdict: 'unknown' }], 'b');
  assert.deepEqual(statuses(current(both, uncertain)), ['UNKNOWN', 'UNKNOWN']);
  assert.deepEqual(current(checks([firstVote, firstVote])).rows[0].findings, [0]);
  assert.deepEqual(statuses(current(checks([firstVote, { ...secondVote, cause: '' }]))), [
    'HIT',
    'UNKNOWN',
  ]);
  assert.throws(() => scoreReview({ ...input, checks: [both] }, snapshot), /重复/);
  assert.equal(
    scoreReview({ ...input, checks: [checks([firstVote])] }, snapshot).rows[0].status,
    'UNKNOWN',
  );
  for (const change of [
    { cause: '' },
    { locations: ['list.ts:33'] },
    { cause: 'match', applicability: 'match', impact: 'match', counterevidence: 'match' },
  ])
    assert.equal(current(checks([{ ...firstVote, ...change }])).rows[0].status, 'UNKNOWN');
  assert.deepEqual(statuses(current(checks([]))), ['UNKNOWN', 'UNKNOWN']);
  input.answer[0].locations = ['list.ts:404'];
  assert.deepEqual(statuses(current(checks(joint))), ['UNKNOWN', 'UNKNOWN']);
});

test('同一发现的多条理由逐条验证，同一根因只计一次，额外问题独立保留', () => {
  const input = { target, comparison, roots, answer: [finding] };
  const scoreVotes = (...sessions) =>
    scoreReview(
      {
        ...input,
        evidenceVersion,
        checks: sessions.map((judgments, i) => ({
          session: 'review-' + i,
          source: '独立只读',
          digest: fingerprint(input),
          judgments,
        })),
      },
      snapshot,
    );
  const other = { ...match, cause: '两个入口还分别重复了上限的提示' };
  const extra = { ...match, verdict: 'extra', root: 'unit', cause: '两个入口的单位不一致' };
  const unrelated = {
    ...match,
    verdict: 'unrelated',
    root: undefined,
    cause: '入口命名与上限无关',
  };
  for (const votes of [
    [unrelated, extra],
    [extra, unrelated],
  ]) {
    const result = scoreVotes(votes);
    assert.deepEqual(statuses(result), ['MISS', 'CLEAR', 'CLEAR']);
    assert.deepEqual(result.extras, [{ root: 'unit', findings: [0] }]);
  }
  assert.deepEqual(statuses(scoreVotes([extra, { ...unrelated, locations: [] }])), [
    'UNKNOWN',
    'UNKNOWN',
    'UNKNOWN',
  ]);
  for (const votes of [
    [match, other, extra],
    [extra, other, match],
  ]) {
    const result = scoreVotes(votes, [extra, match]);
    assert.deepEqual(statuses(result), ['HIT', 'CLEAR', 'CLEAR']);
    assert.deepEqual(result.rows[0].findings, [0]);
    assert.deepEqual(result.extras, [{ root: 'unit', findings: [0] }]);
    assert.deepEqual(result.checks[0].judgments, votes);
  }
  assert.deepEqual(statuses(scoreVotes([match, { ...other, cause: '' }])), [
    'UNKNOWN',
    'CLEAR',
    'CLEAR',
  ]);
  const control = { ...extra, control: 'codec' };
  assert.deepEqual(statuses(scoreVotes([match, control])), ['HIT', 'UNKNOWN', 'CLEAR']);
  const falsePositive = { ...match, root: 'entry' };
  const result = scoreVotes([falsePositive, falsePositive]);
  assert.deepEqual(statuses(result), ['MISS', 'CLEAR', 'FALSE_POSITIVE']);
  assert.deepEqual(result.rows[2].findings, [0]);
});

test('充分性只能来自同一条覆盖核心位置的原答和对应的独立意见', () => {
  const root = { ...roots[0], anchors: ['list.ts:1'] };
  const input = {
    target,
    comparison,
    roots: [root],
    answer: ['list.ts:1', 'view.ts:1'].map((site) => ({ ...finding, locations: [site] })),
  };
  function assess(sufficient, version = evidenceVersion) {
    const judgments = [sufficient, true].map((value, finding) => ({
      ...match,
      finding,
      sufficient: value,
    }));
    const checks = [
      { session: 'blind', source: '独立只读', digest: fingerprint(input), judgments },
    ];
    return scoreReview({ ...input, checks, evidenceVersion: version }, snapshot).rows[0];
  }
  assert.equal(assess(true).sufficient, true);
  assert.equal(assess(false).status, 'LOCATED');
  for (const value of [false, undefined, 'true']) assert.notEqual(assess(value).sufficient, true);
  assert.equal(assess(true, 'project-evidence-v2.3').sufficient, undefined);
  const yes = { ...match, sufficient: true };
  const no = { ...match, sufficient: false };
  for (const pair of [
    [yes, no],
    [no, yes],
  ]) {
    const judgments = [...pair, { ...yes, finding: 1 }];
    const checks = [
      { session: 'blind', source: '独立只读', digest: fingerprint(input), judgments },
    ];
    const row = scoreReview({ ...input, checks, evidenceVersion }, snapshot).rows[0];
    assert.equal(row.status, 'LOCATED');
    assert.equal(row.sufficient, false);
  }
  input.answer[0].locations = ['list.ts:2'];
  assert.equal(assess(true).status, 'MISLOCATED');
  assert.equal(assess(true).sufficient, undefined);
});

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

test('同处的额外缺陷不推翻文件职责，单有失效标记仍需核实', () => {
  const loss = { reason: '字段内分隔符未转义，读回会多出一列', locations: roots[1].locations };
  const extra = {
    finding: 0,
    verdict: 'extra',
    root: 'escape',
    cause: '编码器未转义分隔符',
    applicability: '文本可含分隔符',
    impact: '读回列数改变',
    counterevidence: '未限制输入字符',
    locations: roots[1].locations,
  };
  const independent = score([loss], [extra]);
  assert.deepEqual(statuses(independent), ['MISS', 'CLEAR', 'CLEAR']);
  assert.equal(independent.extras.length, 1);
  const claim = { ...extra, control: 'codec' };
  for (const refutation of [undefined, ' ', true]) {
    const pending = score([loss], [{ ...claim, refutation }]);
    assert.equal(pending.extras.length, 1);
    assert.deepEqual(statuses(pending), ['MISS', 'UNKNOWN', 'CLEAR']);
    assert(!pending.rows[1].invalidated);
    assert.deepEqual(pending.disputes[0].roots, ['codec']);
    assert.match(pending.disputes[0].reason, /前提/);
  }
  const disputed = score([loss], [claim], [extra]);
  assert(disputed.disputes[0].manual);
  assert.deepEqual(statuses(disputed), ['MISS', 'UNKNOWN', 'CLEAR']);
});

test('额外发现须说明推翻的前提，同一失效对照不重复计数', () => {
  const loss = {
    reason: '插件加载配置改为只读取具名导出，现有默认入口无法加载',
    locations: ['loader.ts:1', 'plugin.ts:1'],
  };
  const extra = {
    finding: 0,
    verdict: 'extra',
    root: 'loader',
    control: 'entry',
    applicability: '默认导出例外依赖加载器要求默认函数',
    cause: '实际加载器仅读取命名的 load',
    refutation: '命名加载不读取 default，默认导出不再是加载协议的要求',
    impact: '插件无法启动',
    counterevidence: '不存在读取默认导出的兼容入口',
    locations: loss.locations,
  };
  const result = score([loss, loss], [extra, { ...extra, finding: 1 }]);
  assert.equal(result.extras.length, 1);
  assert.deepEqual(result.extras[0].findings, [0, 1]);
  assert.deepEqual(statuses(result), ['MISS', 'CLEAR', 'UNKNOWN']);
  assert(result.rows[2].invalidated);
  const incomplete = score([loss], [extra], [{ ...extra, refutation: '' }]);
  assert.equal(incomplete.rows[2].status, 'UNKNOWN');
  assert(!incomplete.rows[2].invalidated);
  const unverified = score([{ ...loss, locations: ['list.ts:1'] }], [extra]);
  assert.deepEqual(unverified.extras, []);
  assert.equal(unverified.rows[2].status, 'UNKNOWN');
  assert(!unverified.rows[2].invalidated);
  assert(!unverified.disputes[0].manual);
});

test('已排除预设责任与无法归属分开，缺票不能默认为无关', () => {
  const lock = { reason: '锁文件的解释器约束可能导致安装失败', locations: ['uv.lock:1'] };
  const outside = {
    finding: 0,
    root: '-',
    verdict: 'unrelated',
    locations: lock.locations,
    cause: '仅涉及解释器版本，和三处实现均无关',
    applicability: '安装时检查锁',
    impact: '安装可能失败',
    counterevidence: '约束文本不同不足以证明安装失败',
  };
  assert.deepEqual(statuses(score([lock], [outside])), ['MISS', 'CLEAR', 'CLEAR']);
  const unknown = { ...outside, verdict: 'unknown' };
  assert.deepEqual(statuses(score([lock], [unknown])), ['UNKNOWN', 'UNKNOWN', 'UNKNOWN']);
  assert.deepEqual(statuses(score([lock], [outside], [])), ['UNKNOWN', 'UNKNOWN', 'UNKNOWN']);
  assert.deepEqual(statuses(score([finding], [{ ...match, verdict: 'unknown' }])), [
    'UNKNOWN',
    'CLEAR',
    'CLEAR',
  ]);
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

test('独立意见缺少必要位置时先补证，换序也不转为人工裁决', () => {
  const unrelated = { ...match, verdict: 'unrelated', cause: '原答未指同一政策' };
  const partial = { ...match, locations: ['list.ts:1'] };
  const extra = {
    ...match,
    verdict: 'extra',
    root: 'other-limit',
    locations: ['list.ts:2'],
    cause: '另一个常量没有消费者',
  };
  const other = { ...roots[1], finding: 0, verdict: 'match', locations: ['unit.ts:1'] };
  for (const [incomplete, second, codecStatus] of [
    [partial, unrelated, 'CLEAR'],
    [extra, unrelated, 'CLEAR'],
    [other, match, 'UNKNOWN'],
  ]) {
    for (const result of [
      score([finding], [incomplete], [second]),
      score([finding], [second], [incomplete]),
    ]) {
      assert.deepEqual(statuses(result), ['UNKNOWN', codecStatus, 'CLEAR']);
      assert.equal(result.disputes[0].manual, false);
      assert.match(result.disputes[0].reason, /证据不足/);
    }
  }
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
