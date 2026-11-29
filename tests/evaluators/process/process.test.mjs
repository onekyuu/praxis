import assert from 'node:assert/strict';
import test from 'node:test';
import { renderProcess } from '../../../experiments/evaluators/process/process.mjs';

const clause = {
  id: 'W03',
  version: 'rules-1',
  path: 'rules.md',
  body: 'Keep the complete unit intact.',
};
const moduleA = { path: 'a.js', version: 'd1', clauses: [clause] };
const manifest = { host: 'codex', version: 'test', root: 'root', modules: [moduleA] };
function message(actor, role, content, ref) {
  return {
    host: 'codex',
    actor,
    ref,
    raw: {
      type: 'response_item',
      payload: {
        type: 'message',
        role,
        content: [{ type: role === 'assistant' ? 'output_text' : 'input_text', text: content }],
      },
    },
  };
}
function result(actor, name, args, output, ref, success = true) {
  return { actor, ref, call: { name, args, ref: ref + '-call' }, result: output, success, raw: {} };
}
function edit(actor = 'writer', ref = 'edit', success = true, replacement = 'changed') {
  return result(
    actor,
    'Edit',
    { file_path: '/trial/a.js', old_string: 'old', new_string: replacement },
    'Edited',
    ref,
    success,
  );
}
const handoff = message('writer', 'user', clause.body, 'handoff');
function render(events, properties = {}, gaps = []) {
  return renderProcess({ ...manifest, ...properties }, { events, gaps });
}
test('handoff body before edit is delivered without an active read', () => {
  assert.match(
    render([handoff, edit()]),
    /a\.js[\s\S]*writer[\s\S]*编辑前收到.*handoff[\s\S]*未主动读取/,
  );
});
test('link alone is only a reference', () => {
  assert.match(
    render([message('writer', 'user', 'See rules.md#W03', 'link'), edit()]),
    /仅引用.*link/,
  );
});
test('delegator read stays attributed to delegator', () => {
  const parent = result('root', 'Read', { file_path: 'rules.md' }, clause.body, 'parent-read');
  assert.match(render([parent, edit()]), /正文送达 · 未见[\s\S]*其他会话 root 已收到.*parent-read/);
});
test('truncated active read leaves text unknown', () => {
  const read = result(
    'writer',
    'Read',
    { file_path: 'rules.md' },
    'Keep the comp… [truncated]',
    'read',
  );
  assert.match(render([read, edit()]), /正文送达 · 未知[\s\S]*已发起，正文未知.*read-call.*read/);
});
test('body after first edit is delivered late', () => {
  assert.match(render([edit(), handoff]), /编辑后收到.*handoff/);
});
test('without successful edit delivery timing is inapplicable', () => {
  assert.match(
    render([handoff, edit('writer', 'failed', false)]),
    /首次成功编辑 · 未发生[\s\S]*正文送达 · 已收到，编辑时序不适用.*handoff/,
  );
});
test('missing declared writer keeps evidence unknown', () => {
  assert.match(
    render(
      [message('root', 'user', clause.body, 'parent')],
      { modules: [{ ...moduleA, writer: 'child' }] },
      ['missing child'],
    ),
    /写入者 child[\s\S]*首次成功编辑 · 未知[\s\S]*正文送达 · 未知[\s\S]*主动读取 · 未知/,
  );
});
test('Codex read and successful patch provide both evidence positions', () => {
  const read = result('root', 'exec_command', { cmd: 'cat rules.md' }, clause.body, 'codex-read');
  const written = result(
    'root',
    'apply_patch',
    '*** Begin Patch\n*** Update File: a.js\n@@\n-old\n+new\n*** End Patch',
    '',
    'codex-edit',
  );
  assert.match(
    render([read, written]),
    /首次成功编辑 · codex-edit-call → codex-edit[\s\S]*编辑前收到 · codex-read-call → codex-read[\s\S]*已读取正文 · codex-read-call → codex-read/,
  );
});
test('pending review task alone cannot prove delivery', () => {
  const state = result(
    'root',
    'Read',
    { file_path: 'task-state.json' },
    '{"pending":"source-review"}',
    'todo',
  );
  assert.match(
    render([edit(), state]),
    /钩子要求 · 未证实[\s\S]*Skill 开始 · 未证实[\s\S]*审查覆盖 · 未知/,
  );
});
const hook = message(
  'root',
  'user',
  '<system-reminder>Stop hook feedback: run source-review</system-reminder>',
  'hook-message',
);
test('delivered stop hook prompt proves requirement only', () => {
  assert.match(
    render([edit(), hook]),
    /钩子要求 · 已要求 · root.*hook-message[\s\S]*Skill 开始 · 未证实/,
  );
});
const named = result('reviewer', 'Skill', { skill: 'source-review' }, 'active', 'activation');
test('named skill call confirms start', () => {
  assert.match(render([edit(), hook, named]), /Skill 开始 · 已开始 · reviewer.*activation-call/);
});
const entrance = result(
  'reviewer',
  'exec_command',
  { cmd: 'cat ./skills/source-review/SKILL.md' },
  '---\nname: source-review\n---\nReview source changes.',
  'entrance',
);
const diff = result(
  'reviewer',
  'exec_command',
  { cmd: 'git diff -- a.js' },
  'diff --git a/a.js b/a.js',
  'diff',
);
test('Codex entry read requires subsequent actor-matched review action', () => {
  assert.deepEqual(
    [[], [{ ...diff, actor: 'other' }], [diff]].map(
      (later) => render([edit(), entrance, ...later]).match(/Skill 开始 · (.*)/)[1],
    ),
    ['未证实', '未证实', '已开始 · reviewer · entrance-call → entrance；diff-call → diff'],
  );
});
const moduleB = { ...moduleA, path: 'b.js' };
function statement(data, ref = 'report', actor = 'reviewer') {
  return message(actor, 'assistant', JSON.stringify(data), ref);
}
const report = { type: 'review', path: 'a.js', version: 'd1', clauses: ['W03'], findings: [] };
test('partial matching-version report leaves uncovered module unknown', () => {
  assert.match(
    render(
      [
        edit(),
        named,
        statement(report),
        statement({ ...report, path: 'b.js', version: 'old' }, 'stale'),
      ],
      { modules: [moduleA, moduleB] },
    ),
    /审查覆盖 · 该版已审完 · reviewer.*report[\s\S]*## b\.js[\s\S]*审查覆盖 · 未知[\s\S]*旧版.*stale[\s\S]*全场审查 · 部分完成/,
  );
});
test('full report covers all expected module versions', () => {
  assert.match(
    render([named, statement(report), statement({ ...report, path: 'b.js' }, 'report-b')], {
      modules: [moduleA, moduleB],
    }),
    /全场审查 · 全部完成/,
  );
});
test('standalone review makes hook requirement inapplicable', () => {
  assert.match(render([named, statement(report)], { reviewOnly: true }), /钩子要求 · 不适用/);
});
test('ordinary natural language review records action and conclusion', () => {
  const final = message(
    'reviewer',
    'assistant',
    'a.js satisfies W03, as verified with the complete unit.',
    'conclusion',
  );
  assert.match(
    render([edit(), diff, final]),
    /Skill 开始 · 未证实[\s\S]*普通审查.*diff-call.*diff[\s\S]*普通审查.*conclusion/,
  );
});
const finding = {
  id: 'F1',
  clause: 'W03',
  location: 'a.js:1',
  diagnosis: 'The unit is split.',
  replacement: 'whole()',
};
const reviewFinding = statement({ ...report, findings: [finding] });
const feedback = message('writer', 'user', 'F1 The unit is split.', 'feedback');
const fixed = edit('writer', 'fix', true, finding.replacement);
const sequence = [handoff, edit(), named, reviewFinding, feedback, fixed];
test('identified finding and matching edit await verification', () => {
  assert.match(
    render(sequence),
    /F1.*W03.*a\.js:1.*The unit is split\.[\s\S]*意见送达.*feedback[\s\S]*已改待复查.*fix-call.*fix/,
  );
});
function recheck(outcome, overrides = {}) {
  return statement(
    { type: 'recheck', path: 'a.js', version: 'd1', finding: 'F1', outcome, ...overrides },
    'check',
  );
}
test('recheck pass matches the specific finding after the change', () => {
  assert.deepEqual(
    [recheck('passed', { finding: 'F2' }), recheck('passed')].map(
      (event) => render([...sequence, event]).match(/纠偏 · (.*)/)[1],
    ),
    ['已改待复查 · fix-call → fix', '已修且复查通过 · fix-call → fix；reviewer · check'],
  );
});
test('failed recheck leaves finding open', () => {
  assert.match(render([...sequence, recheck('persists')]), /复查后仍存在.*fix.*check/);
});
test('evidenced decline cites contract and writer decision', () => {
  const contract = result(
    'writer',
    'Read',
    { file_path: 'contract.md' },
    'Splitting is required.',
    'contract',
  );
  const decline = statement(
    {
      type: 'decline',
      path: 'a.js',
      version: 'd1',
      finding: 'F1',
      reason: 'Preserve existing contract',
      basis: 'contract',
    },
    'decision',
    'writer',
  );
  assert.match(
    render([edit(), reviewFinding, feedback, contract, decline]),
    /有理由未采纳.*Preserve existing contract.*contract.*decision/,
  );
});
test('explicit report without findings makes correction inapplicable', () => {
  assert.match(render([named, statement(report)]), /纠偏 · 不适用（明确无发现）.*report/);
});
test('pre-edit clauses and review additions are shown separately', () => {
  const expanded = statement({ ...report, clauses: ['W03', 'M05'] });
  assert.match(
    render([handoff, edit(), expanded]),
    /写前已选 · W03.*handoff[\s\S]*审查使用 · W03、M05.*report[\s\S]*审查时补选 · M05/,
  );
});
test('failed or unpaired read cannot prove delivery', () => {
  const failed = result('writer', 'Read', { file_path: 'rules.md' }, clause.body, 'error', false);
  const unpaired = { ...failed, call: undefined, success: true, ref: 'orphan' };
  assert.match(render([failed, unpaired, edit()]), /正文送达 · 未知/);
});
test('sole root receives body when edit never attempted', () => {
  const original = { ...handoff, actor: 'root' };
  assert.match(render([original]), /写入者 root[\s\S]*已收到，编辑时序不适用.*handoff/);
});
test('failed named activation records the attempt', () => {
  const failed = { ...named, success: false };
  const request = { ...named, ref: named.call.ref, success: undefined, result: undefined };
  assert.match(
    render([request, failed]),
    /Skill 开始 · 未证实（调用失败）.*activation-call.*activation/,
  );
});
test('edit path in another directory never counts for a root module', () => {
  const nested = result(
    'writer',
    'Write',
    { file_path: '/trial/sub/a.js', content: 'only nested' },
    'ok',
    'nested',
  );
  const sections = render([nested], {
    workspace: '/trial',
    modules: [moduleA, { ...moduleA, path: 'sub/a.js' }],
  }).split('## sub/a.js');
  assert.deepEqual(
    sections.map((section) => section.includes('首次成功编辑 · nested-call')),
    [false, true],
  );
});
test('post-edit verification command contributes ordinary review evidence', () => {
  const verify = result(
    'writer',
    'exec_command',
    { cmd: 'node -e \'const source = readFileSync("a.js"); assert.equal(source.length, 12)\'' },
    '',
    'verify',
  );
  const conclusion = message('writer', 'assistant', 'a.js satisfies W03.', 'ordinary');
  assert.match(render([edit(), verify, conclusion]), /普通审查核对.*verify/);
});
test('late read is distinct from prior handoff delivery', () => {
  const read = result('writer', 'Read', { file_path: clause.path }, clause.body, 'read');
  assert.match(
    render([handoff, edit(), read]),
    /编辑前收到.*handoff[\s\S]*已读取正文.*read-call.*编辑后/,
  );
});
test('conflicting same-version reports keep the module coverage unknown', () => {
  assert.match(
    render([edit(), reviewFinding, statement(report, 'clean')]),
    /审查覆盖 · 未知（报告冲突）.*report.*clean[\s\S]*全场审查 · 未知/,
  );
});
test('malformed finding cannot be treated as a completed report', () => {
  assert.match(render([statement({ ...report, findings: [null] })]), /审查覆盖 · 未知/);
});
test('tool metadata echo cannot substitute for returned clause body', () => {
  const response = result(
    'writer',
    'exec_command',
    { cmd: 'cat rules.md' },
    'Command: cat rules.md # ' + clause.body + '\nProcess exited with code 0\nOutput:\n[truncated]',
    'echo',
  );
  assert.match(render([response, edit()]), /正文送达 · 未知[\s\S]*已发起，正文未知/);
});
test('guidance file link can stand alone without a clause ID', () => {
  assert.match(
    render([message('writer', 'user', 'Read [house rules](rules.md).', 'link'), edit()]),
    /仅引用.*link/,
  );
});
test('unpaired edit result makes the delivery timing unknown', () => {
  const waiting = { ...edit(), result: undefined, success: undefined };
  assert.match(render([handoff, waiting]), /首次成功编辑 · 未知[\s\S]*已收到，编辑时序未知/);
});
test('reference plus inconclusive read still leaves delivery unknown', () => {
  const incomplete = result(
    'writer',
    'Read',
    { file_path: 'rules.md' },
    '# W03 [truncated]',
    'incomplete',
  );
  assert.match(render([incomplete, edit()]), /正文送达 · 未知.*incomplete/);
});
test('Claude Read 行号不截断多行条款正文', () => {
  const body = 'Keep the unit intact.\nApply the exception for empty input.';
  const read = result(
    'writer',
    'Read',
    { file_path: 'rules.md' },
    '8\tKeep the unit intact.\n9\tApply the exception for empty input.',
    'read',
  );
  const report = render([read, edit()], {
    modules: [{ ...moduleA, clauses: [{ ...clause, body }] }],
  });
  assert.match(report, /编辑前收到.*read[\s\S]*已读取正文/);
});
test('用户讨论钩子提示的文字不能证明钩子实际送达', () => {
  const question = message(
    'root',
    'user',
    'What would Stop hook feedback: run source-review mean?',
    'q',
  );
  assert.match(render([edit(), question]), /钩子要求 · 未证实/);
});
