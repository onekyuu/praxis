import test from 'node:test';
import assert from 'node:assert/strict';
import { renderUsage } from '../../../experiments/evaluators/process/usage.mjs';

const basis = 'input+output+independent-cache';
const manifest = { host: 'codex', version: 'test', root: 'main' };
function event(raw, n, extra = {}) {
  return { host: 'codex', actor: 'main', ref: 'rollout:' + n, raw, ...extra };
}
function codex(id, usage, n, extra = {}) {
  return event(
    {
      type: 'event_msg',
      payload: { type: 'token_usage_record', response_id: id, turn_id: 't', usage },
    },
    n,
    extra,
  );
}
function claude(id, usage, n, content = []) {
  return event({ type: 'assistant', message: { id, model: 'response-alias', usage, content } }, n, {
    host: 'claude',
  });
}
function report(events, options = {}) {
  return renderUsage({ ...manifest, ...options }, { events, gaps: [] });
}
const input = { input_tokens: 10, output_tokens: 2 };
test('counts a repeated Codex response once', () => {
  assert.match(report([codex('r', input, 1), codex('r', input, 2)]), /已知小计：12\b/);
});
test('同一响应的用量不随正文展示或重复日志改变，不同会话分别计入', () => {
  const usage = { ...input, cached_input_tokens: 6 };
  const other = codex('r', { input_tokens: 4, output_tokens: 1 }, 4, { actor: 'other' });
  const reports = ['正文', '> 正文 SHA-256：`' + 'a'.repeat(64) + '`\n\n正文', '[truncated]'].map(
    (output) =>
      report([
        event({ type: 'response_item', payload: { type: 'function_call_output', output } }, 1),
        codex('r', usage, 2),
        codex('r', usage, 3),
        other,
      ]),
  );
  for (const md of reports) {
    assert.equal(md, reports[0]);
    assert.match(md, /已知小计：17\b/);
    assert.match(md, /整场总量：未知/);
  }
});
test('takes the completed Claude usage across repeated message blocks', () => {
  const usage = { ...input, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  assert.match(
    report([
      claude('m', { ...usage, output_tokens: 1 }, 1),
      claude('m', usage, 2),
      claude('m', usage, 3),
    ]),
    /已知小计：12\b/,
  );
});
test('lists included Codex cache reads without adding them', () => {
  const md = report([codex('r', { ...input, cached_input_tokens: 6 }, 1)]);
  assert.match(md, /\| 10 \| 2 \| 6 \| 未知 \| 未知 \| 12 \|/);
});
test('lists included reasoning without adding it to output', () => {
  const md = report([codex('r', { ...input, reasoning_output_tokens: 1 }, 1)]);
  assert.match(md, /\| 10 \| 2 \| 未知 \| 未知 \| 1 \| 12 \|/);
});
test('adds independently metered Claude cache reads and writes once', () => {
  const md = report([
    claude('m', { ...input, cache_read_input_tokens: 6, cache_creation_input_tokens: 3 }, 1),
  ]);
  assert.match(md, /\| 10 \| 2 \| 6 \| 3 \| 未知 \| 21 \|/);
});
test('preserves missing billing fields and totals as unknown', () => {
  const md = report([claude('m', input, 1)]);
  assert.match(md, /\| 10 \| 2 \| 未知 \| 未知 \| 未知 \| 未知 \|[\s\S]*已知小计：未知/);
});
test('reads native top-level Codex usage with nested cache-write detail', () => {
  const raw = {
    type: 'token_usage_record',
    payload: { response_id: 'r', usage: { ...input, cache_write_input_tokens: 1 } },
  };
  assert.match(report([event(raw, 1)]), /\| 10 \| 2 \| 未知 \| 1 \| 未知 \| 12 \|/);
});
test('lists Claude response thinking tokens already included in output', () => {
  const md = report([
    claude(
      'm',
      {
        ...input,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
        output_tokens_details: { thinking_tokens: 1 },
      },
      1,
    ),
  ]);
  assert.match(md, /\| 10 \| 2 \| 0 \| 0 \| 1 \| 12 \|/);
});
function snapshot(total_tokens, n, extra = {}) {
  return event(
    {
      type: 'event_msg',
      payload: { type: 'token_count', info: { total_token_usage: { total_tokens } } },
    },
    n,
    extra,
  );
}
test("subtracts the same actor's starting counter reading", () => {
  assert.match(report([snapshot(100, 1, { baseline: true }), snapshot(130, 2)]), /已知小计：30\b/);
});
test('marks a counter reset and retains a later comparable interval', () => {
  const md = report([snapshot(100, 1, { baseline: true }), snapshot(3, 2), snapshot(8, 3)]);
  assert.match(md, /已知小计：5\b[\s\S]*计数器重置.*rollout:1.*rollout:2/);
});
test('identifies a missing start reading without assuming zero', () => {
  assert.match(report([snapshot(130, 2)]), /已知小计：未知[\s\S]*缺少起点.*rollout:2/);
});
test('reconciles child usage already contained by a parent counter', () => {
  const md = report(
    [
      snapshot(100, 1, { baseline: true, time: '2026-11-29T00:00:00Z' }),
      codex('child-response', input, 2, { actor: 'child', time: '2026-11-29T00:00:01Z' }),
      snapshot(130, 3, { time: '2026-11-29T00:00:02Z' }),
    ],
    { inclusiveCounters: [{ actor: 'main', includes: ['child'], ref: 'provider:1' }] },
  );
  assert.match(md, /已知小计：30\b[\s\S]*provider:1/);
});
const paid = { ...input, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const write = { type: 'tool_use', name: 'Write', input: { file_path: 'a.js' } };
const review = { type: 'tool_use', name: 'Skill', input: { skill: 'source-review' } };
test('attributes the response issuing a write to its writer', () => {
  assert.match(report([claude('m', paid, 1, [write])]), /\| main \| m \| 写入者 \|/);
});
test('attributes the review action on the same actor independently', () => {
  assert.match(
    report([claude('w', paid, 1, [write]), claude('r', paid, 2, [review])]),
    /\| main \| r \| 审查者 \|/,
  );
});
test('keeps inseparable write and review blocks in a mixed row', () => {
  assert.match(
    report([claude('m', paid, 1, [write]), claude('m', paid, 2, [review])]),
    /\| main \| m \| 写入与审查混合 \|/,
  );
});
test('attributes a request-linked automatic approval to the auxiliary role', () => {
  const approval = event(
    { type: 'event_msg', payload: { type: 'auto_approval', response_id: 'a' } },
    1,
  );
  assert.match(report([approval, codex('a', input, 2)]), /\| main \| a \| 辅助 \|/);
});
test('separates per-turn configuration and response aliases from actual routing', () => {
  const context = event(
    { type: 'turn_context', payload: { turn_id: 't', model: 'config-alias' } },
    1,
  );
  const r = codex('r', input, 2);
  r.raw.payload.model = 'response-alias';
  assert.match(report([context, r]), /\| config-alias \| response-alias \| 未知 \|.*rollout:1/);
});
const total = (tokens) => ({ tokens, basis, complete: true, ref: 'meter:1' });
const tariffs = {
  currency: 'USD',
  ref: '实验冻结价表',
  models: { actual: { input: 2, cacheRead: 0.2, output: 8, cacheWrite: 3 } },
};
const routed = [{ scope: 'run', model: 'actual', ref: 'proxy:1' }];

test('prices Codex included cache and Claude independent cache once using the routed tariff', () => {
  const c = codex('c', { ...input, cached_input_tokens: 6, cache_write_input_tokens: 1 }, 1);
  const m = claude('m', { ...paid, cache_read_input_tokens: 6, cache_creation_input_tokens: 3 }, 2);
  const md = report([c, c, m], { pricing: tariffs, routes: routed, total: total(33) });
  // Codex: 3*2 + 6*.2 + 1*3 + 2*8. Claude: 10*2 + 6*.2 + 3*3 + 2*8.
  assert.match(md, /0\.0000262/);
  assert.match(md, /0\.0000462/);
  assert.match(md, /整场估算：USD 0\.0000724/);
  assert.match(md, /实验冻结价表/);
});

test('reports partial estimates without guessing prices, routes or missing cache evidence', () => {
  const rows = [
    claude('m', paid, 1),
    codex('missing-cache', input, 2),
    claude('unrouted', paid, 3),
  ];
  const routes = rows.slice(0, 2).map((r) => ({
    responseId: r.raw.message?.id ?? r.raw.payload.response_id,
    model: 'actual',
    ref: r.ref,
  }));
  const md = report(rows, { pricing: tariffs, routes, total: total(36) });
  assert.match(md, /已估小计：USD 0\.000036/);
  assert.match(md, /整场估算：未知/);
  assert.match(md, /实际模型未知/);
  assert.match(md, /用量拆分不足/);
});

test('keeps token-only reports unchanged and rejects invalid price sheets', () => {
  assert.doesNotMatch(report([]), /费用估算/);
  assert.throws(
    () => report([], { pricing: { ...tariffs, models: { x: { input: -1 } } } }),
    /费率/,
  );
});

test('explicit fixed-model comparisons preserve unknown routing and work without write tariffs', () => {
  const pricing = {
    ...tariffs,
    referenceModel: 'benchmark',
    models: { benchmark: { input: 2, cacheRead: 0.2, output: 8 } },
  };
  const row = codex('c', { ...input, cached_input_tokens: 6 }, 1);
  const md = report([row], { pricing });
  assert.match(md, /统一参考模型 benchmark/);
  assert.match(md, /角色未知 \| 未知 \| 未知 \| 未知/);
  assert.match(md, /已估小计：USD 0\.0000252/);
  assert.match(md, /整场估算：未知/);
  const writes = claude('w', { ...paid, cache_creation_input_tokens: 2 }, 2);
  assert.match(report([writes], { pricing }), /缺少缓存写入费率/);
  assert.match(report([row], { pricing, total: total(15) }), /整场估算：未知/);
  assert.throws(
    () => report([], { pricing: { ...pricing, referenceModel: 'missing' } }),
    /参考模型费率/,
  );
});
test('reconciles 80 attributed and 15 unknown against 100 with a residual of 5', () => {
  const md = report(
    [
      claude('writer', { ...paid, input_tokens: 78 }, 1, [write]),
      codex('other', { input_tokens: 12, output_tokens: 3 }, 2),
    ],
    {
      routes: [{ responseId: 'writer', model: 'actual-A', ref: 'proxy:1' }],
      total: total(100),
    },
  );
  assert.match(
    md,
    /角色 × 实际模型小计[\s\S]*\| 写入者 \| actual-A \| 80 \|[\s\S]*\| 角色未知 \| 未知 \| 15 \|[\s\S]*已知小计：95[\s\S]*整场总量：100.*meter:1[\s\S]*未归属：5\b/,
  );
});
test('reports a negative reconciliation with both sources', () => {
  assert.match(
    report([codex('r', input, 1)], { total: total(10) }),
    /整场总量：10.*meter:1[\s\S]*对账失败.*-2.*rollout:1/,
  );
});
test('names the missing full-run meter while retaining the subtotal', () => {
  assert.match(report([codex('r', input, 1)]), /已知小计：12[\s\S]*整场总量：未知.*缺少完整/);
});
test('unbound or conflicting routing evidence leaves the actual model unknown', () => {
  const md = report([codex('r', input, 1)], {
    routes: [
      { scope: 'run', model: 'upstream-A', ref: 'proxy:1' },
      { scope: 'run', model: 'upstream-B', ref: 'proxy:2' },
    ],
  });
  assert.match(md, /实际模型未知.*proxy:1.*proxy:2/);
});
test('rejects reconciliation across different token bases', () => {
  const md = report([codex('r', input, 1)], { total: { ...total(20), basis: 'output-only' } });
  assert.match(md, /对账失败.*口径.*output-only/);
  assert.doesNotMatch(md, /未归属：/);
});
test('attributes a same-response structured review or recheck report', () => {
  const docs = [
    { type: 'review', path: 'a.js', version: 'v1', findings: [] },
    { type: 'recheck', path: 'a.js', version: 'v1', finding: 'F1', outcome: 'passed' },
  ];
  const md = report(
    docs.map((doc, n) => claude(doc.type, paid, n, [{ type: 'text', text: JSON.stringify(doc) }])),
  );
  assert.match(md, /\| review \| 审查者 \|[\s\S]*\| recheck \| 审查者 \|/);
});
test('recognizes an explicitly labeled ordinary review conclusion', () => {
  const text = 'Updated the file.\n\nReview: limes.js now satisfies the trailing newline rule.';
  assert.match(report([claude('m', paid, 1, [{ type: 'text', text }])]), /\| m \| 审查者 \|/);
});
test('separates Claude requestedModel from the returned model', () => {
  const row = claude('m', paid, 1);
  row.raw.requestedModel = 'requested-alias';
  assert.match(report([row]), /\| requested-alias \| response-alias \| 未知 \|/);
});
test('keeps the complete usage when a later assistant fragment has fewer fields', () => {
  const md = report([claude('m', paid, 1), claude('m', { output_tokens: 1 }, 2)]);
  assert.match(md, /已知小计：12\b/);
});
test('accounts for a missing response inside a measured interval only once', () => {
  const response = codex('r', input, 2);
  response.raw.payload.thread_token_usage = { total_tokens: 112 };
  const md = report([snapshot(100, 1, { baseline: true }), response, snapshot(130, 3)]);
  assert.match(md, /已知小计：30\b/);
});
test('attributes explicitly linked Codex calls without inheriting unrelated actions', () => {
  const action = event(
    {
      type: 'response_item',
      payload: { type: 'custom_tool_call', name: 'apply_patch', response_id: 'r' },
    },
    1,
  );
  const md = report([action, codex('r', input, 2), codex('other', input, 3)]);
  assert.match(md, /\| r \| 写入者 \|[\s\S]*\| other \| 角色未知 \|/);
});
test('identifies the host, run and coverage when source records are absent', () => {
  const md = renderUsage(manifest, { events: [], gaps: ['根会话没有记录'] });
  assert.match(md, /codex test.*main[\s\S]*已知小计：未知[\s\S]*证据缺口[\s\S]*根会话没有记录/);
});
test('keeps multiple configurations visible for an indivisible counter interval', () => {
  const config = (model) => ({ type: 'turn_context', payload: { model, turn_id: 't' } });
  const md = report([
    event(config('model-A'), 0),
    snapshot(10, 1, { baseline: true }),
    event(config('model-B'), 2),
    snapshot(20, 3),
  ]);
  assert.match(md, /累计差额 \| 角色未知 \| model-A → model-B \| 未知 \| 未知 \|/);
});
test('flags missing response identifiers without guessing whether records are duplicates', () => {
  const md = report([codex(null, input, 1), codex(null, input, 2)]);
  assert.match(md, /已知小计：未知[\s\S]*缺少响应标识.*rollout:1/);
});
test("ignores an echoed response from another thread's rollout", () => {
  const r = codex('echo', input, 1);
  r.raw.payload.thread_id = 'outside';
  assert.match(report([r]), /已知小计：未知[\s\S]*线程.*rollout:1/);
});
test('does not add an unbound counter preceding the single-response copy', () => {
  const md = report([snapshot(100, 1, { baseline: true }), snapshot(112, 2), codex('r', input, 3)]);
  assert.match(md, /已知小计：12\b[\s\S]*仅保留逐笔/);
});
test('leaves the parent remainder unknown when a child interval straddles snapshots', () => {
  const snap = (actor, value, n, baseline = false) =>
    snapshot(value, n, {
      actor,
      baseline,
      time: '2026-11-29T00:00:0' + n + 'Z',
    });
  const md = report(
    [
      snap('main', 100, 0, true),
      snap('child', 40, 1, true),
      snap('main', 110, 2),
      snap('child', 50, 3),
      snap('main', 120, 4),
    ],
    {
      inclusiveCounters: [{ actor: 'main', includes: ['child'], ref: 'provider:1' }],
    },
  );
  assert.match(md, /已知小计：10\b[\s\S]*子项.*rollout:1.*rollout:3.*余额未知/);
});
