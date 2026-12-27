import assert from 'node:assert/strict';
import test from 'node:test';
import { usageLines, usageSummary } from './usage.mjs';

const generated = {
  session: 'g1',
  role: 'generation',
  reused: false,
  tokens: 60,
  uncachedInput: 18,
  toolEvents: 3,
  seconds: 1.5,
};

test('跨样本只计唯一会话，新增与含复用分列，校准及环境准备不摊入质量实验', () => {
  const review = { ...generated, session: 'r', role: 'review', reused: true, tokens: 40 };
  const result = usageSummary([
    { usage: [generated, review] },
    {
      usage: [
        review,
        generated,
        { ...generated, session: 'c', role: 'calibration' },
        { ...generated, session: 's', role: 'setup' },
      ],
    },
  ]);
  assert.deepEqual(result.includingReuse, {
    sessions: 2,
    tokens: 100,
    uncachedInput: 36,
    toolEvents: 6,
    seconds: 3,
    incomplete: [],
  });
  assert.equal(result.fresh.tokens, 60);
  assert.equal(result.byRole.review.includingReuse.tokens, 40);
  assert.equal(result.byRole.calibration.fresh.tokens, 60);
  assert.equal(result.byRole.setup.fresh.tokens, 60);
  assert.deepEqual(result.gaps, []);
  assert.match(usageLines(result).join('\n'), /校准.*60/);
});

test('未测字段保持未知，零次工具调用有据可计，部分测量保留下界', () => {
  const absent = usageSummary([{}]);
  assert.equal(absent.fresh.tokens, null);
  assert.match(usageLines(absent).join('\n'), /未知/);
  const result = usageSummary([
    { usage: [generated, { session: 'v', role: 'verification', reused: false, toolEvents: 0 }] },
  ]);
  assert.equal(result.fresh.tokens, 60);
  assert(result.fresh.incomplete.includes('tokens'));
  assert(!result.fresh.incomplete.includes('toolEvents'));
  assert.equal(result.byRole.verification.fresh.toolEvents, 0);
  assert.equal(result.byRole.verification.fresh.seconds, null);
  assert.match(usageLines(result).join('\n'), /≥60/);
});

test('同一会话的互补字段可合并，冲突、无效值与标识缺失不冒充完整总量', () => {
  const split = { ...generated, session: 'd', role: 'delegation', tokens: null };
  const partial = { ...split, tokens: 30, seconds: null };
  const merged = usageSummary([{ usage: [split, partial] }]);
  assert.equal(merged.fresh.tokens, 30);
  assert.equal(merged.fresh.seconds, 1.5);
  assert.deepEqual(merged.gaps, []);
  const rows = [split, partial, { ...partial, tokens: 50, toolEvents: -1 }, generated];
  const conflict = usageSummary([{ usage: rows }]);
  assert.equal(conflict.fresh.tokens, 60);
  assert.equal(conflict.fresh.sessions, 2);
  assert.deepEqual(conflict, usageSummary([{ usage: rows.toReversed() }]));
  assert.match(usageLines(conflict).join('\n'), /冲突/);
  const lost = usageSummary([{ usage: [generated, { ...generated, session: '' }] }]);
  assert.equal(lost.fresh.tokens, 60);
  assert(lost.fresh.incomplete.includes('sessions'));
  const disputed = usageSummary([{ usage: [generated, { ...generated, reused: true }] }]);
  assert.equal(disputed.fresh.tokens, null);
  assert.equal(disputed.includingReuse.tokens, 60);
  assert.match(usageLines(disputed).join('\n'), /复用状态记录冲突/);
});
