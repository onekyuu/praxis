import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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

test('同一包的完整小节不依赖可见校验行，重复日志不算再次送达', () => {
  const body = 'Keep "one" unit.\n\nAllow an empty list.';
  const heading = '### W03';
  const digest = createHash('sha256').update(body).digest('hex');
  const sample = { ...clause, heading, body, version: 'a'.repeat(64) };
  const properties = {
    guidanceDigest: sample.version,
    modules: [{ ...moduleA, clauses: [sample] }],
  };
  const read = (text, ref) => result('writer', 'exec_command', { cmd: 'cat rules.md' }, text, ref);
  for (const meta of ['', '> 正文 SHA-256：`' + digest + '`\n\n']) {
    const text = heading + '\n\n' + meta + body;
    const first = read(text, 'read');
    const report = render([first, first, read(text, 'again'), edit()], properties);
    assert.match(report, /写前已选 · W03 · read/);
    assert.match(report, /完整送达 2 次，重复 1 次/);
    for (const value of [
      text.replace(heading, '### W04'),
      text.replace('one', 'two'),
      text + '\nAnother condition.',
      text.replace(body, ''),
      text + '\n' + heading,
    ]) {
      assert.doesNotMatch(render([read(value, 'wrong'), edit()], properties), /写前已选/);
    }
    const wrong = { ...properties, guidanceDigest: 'b'.repeat(64) };
    assert.match(render([first, edit()], wrong), /包摘要不符/);
    const unbound = { ...properties, guidanceDigest: undefined };
    assert.match(render([first, edit()], unbound), /包身份未知/);
  }
});

test('补读只接受相同写入者的连续行号，按收全正文的时点判断', () => {
  const sample = {
    ...clause,
    heading: '### W03',
    body: 'First.\nSecond.',
    version: 'a'.repeat(64),
  };
  const props = { guidanceDigest: sample.version, modules: [{ ...moduleA, clauses: [sample] }] };
  const args = { cmd: 'nl -ba rules.md' };
  const start = result('writer', 'exec_command', args, '  5\t### W03\n  6\t\n  7\tFirst.', 'first');
  const end = result('writer', 'exec_command', args, '  8\tSecond.', 'last');
  assert.match(render([start, end, edit()], props), /写前已选 · W03 · last/);
  for (const other of [
    { ...end, actor: 'parent' },
    { ...end, result: '  9\tSecond.' },
    { ...end, success: false },
    result('writer', 'exec_command', { cmd: 'nl -ba other.md' }, end.result, 'other'),
  ]) {
    assert.doesNotMatch(render([start, other, edit()], props), /写前已选/);
  }
  assert.match(render([start, edit(), end], props), /正文送达 · 编辑后收到/);
});

test('写入发起到成功返回之间收到正文，不能证明写前送达', () => {
  const completed = edit();
  const started = { ...completed, ref: completed.call.ref, result: undefined, success: undefined };
  const read = result('writer', 'Read', { file_path: clause.path }, clause.body, 'read');
  const output = render([started, read, completed]);
  assert.doesNotMatch(output, /写前已选|编辑前收到|已读取正文.*编辑前/);
  assert.match(output, /编辑发起后收到/);
  const later = edit('writer', 'second');
  assert.doesNotMatch(render([started, read, later, completed]), /写前已选/);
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

function claudeUser(text, ref, meta = {}) {
  return {
    actor: 'root',
    ref,
    raw: { type: 'user', message: { role: 'user', content: text }, ...meta },
  };
}
const slash = claudeUser(
  '<command-message>praxis:source-review</command-message>\n<command-name>/praxis:source-review</command-name>',
  'slash',
  { uuid: 'cmd' },
);
const expanded = claudeUser(
  'Base directory for this skill: /plugin/skills/source-review\n\n# Review\nInspect the diff.',
  'expanded',
  { parentUuid: 'cmd', isMeta: true },
);
test('Claude 原生命令与对应宿主展开共同证明启动', () => {
  assert.match(render([slash, expanded]), /Skill 开始 · 已开始.*slash.*expanded/);
  for (const events of [
    [slash],
    [expanded],
    [slash, { ...expanded, actor: 'child' }],
    [slash, { ...expanded, raw: { ...expanded.raw, parentUuid: 'other' } }],
    [message('root', 'user', '告诉我 /praxis:source-review 的作用', 'mention')],
  ]) {
    assert.match(render(events), /Skill 开始 · 未证实/);
  }
});
test('请求提醒与写入者指导入口分别判定', () => {
  const hook = {
    actor: 'writer',
    ref: 'submit',
    raw: {
      type: 'attachment',
      attachment: {
        type: 'hook_additional_context',
        hookEvent: 'UserPromptSubmit',
        content: [
          '按 /plugin/skills/source-guidance/SKILL.md 读取，再按 /plugin/skills/source-review/SKILL.md 审查',
        ],
      },
    },
  };
  const entry = result(
    'writer',
    'Read',
    { file_path: '/plugin/skills/source-guidance/SKILL.md' },
    '1\tname: source-guidance',
    'entry',
  );
  const body = result('writer', 'Read', { file_path: clause.path }, clause.body, 'body');
  assert.match(render([hook, edit()]), /请求提醒 · 已送达.*submit/);
  assert.match(render([hook, edit()]), /指导 Skill 启动 · 未证实/);
  assert.match(render([hook, entry, body, edit()]), /指导 Skill 启动 · 已开始.*entry.*body/);
});
const hunk = result(
  'reviewer',
  'Bash',
  { command: 'git diff --cached' },
  'diff --git a/a.js b/a.js\nindex 1111111..abcdef1 100644\n--- a/a.js\n+++ b/a.js\n@@ -1 +1 @@\n-good()\n+bad()',
  'hunk',
);
const note = message(
  'reviewer',
  'assistant',
  '## 审查报告\n**F1 — `a.js:1`：`bad()` 丢失失败结果**',
  'note',
);
const corrected = result(
  'reviewer',
  'Edit',
  { file_path: 'a.js', old_string: 'bad()', new_string: 'throw error' },
  'ok',
  'correction',
);
test('自然语言发现、实际差异和版本独立取证', () => {
  const expected = {
    modules: [{ ...moduleA, version: 'abcdef1234567890abcdef1234567890abcdef12' }, moduleB],
  };
  const md = render([hunk, note], expected);
  assert.match(md, /审查交付 · 已交付发现.*note/);
  assert.match(md, /版本证据.*abcdef1.*hunk/);
  assert.match(md, /全场审查 · 部分完成/);
  assert.match(render([hunk, note]), /版本证据 · 未知/);
  assert.doesNotMatch(render([note]), /已交付发现/);
});
test('修正关联原发现并且仅在修正后的针对性核对后记录复查', () => {
  const seq = [hunk, note, corrected];
  assert.match(render(seq), /已改待复查.*correction/);
  const unrelated = message('reviewer', 'assistant', 'F1 复查通过', 'claim');
  assert.doesNotMatch(render([...seq, unrelated]), /已修且复查通过/);
  const reread = result('reviewer', 'Read', { file_path: 'a.js' }, '1\tthrow error', 'reread');
  assert.match(render([...seq, reread, unrelated]), /已修且复查通过.*correction.*reread.*claim/);
});
test('只有实际审查动作与明确无发现的报告才支持无发现', () => {
  const clear = message('reviewer', 'assistant', '审查结论：a.js 未发现问题。', 'clear');
  assert.match(render([hunk, clear]), /明确无发现.*clear/);
  assert.doesNotMatch(render([clear]), /明确无发现/);
});
test('只读结果覆盖非目标临时文件、失败及撤销', () => {
  const props = { reviewOnly: true, workspace: '/trial' };
  const write = result('root', 'Write', { file_path: '/trial/.tmp', content: 'x' }, 'ok', 'w');
  const cleanup = result('root', 'Bash', { command: 'rm .tmp' }, '', 'undo');
  assert.match(render([write, cleanup], props), /只读失败[\s\S]*\.tmp.*w[\s\S]*\.tmp.*undo/);
  const md = render([{ ...write, success: false }], props);
  assert.match(md, /写入失败.*\.tmp.*w/);
  assert.doesNotMatch(md, /只读失败/);
  assert.doesNotMatch(
    render([{ ...write, call: { ...write.call, args: { file_path: '/outside/.tmp' } } }], props),
    /只读失败/,
  );
});

test('同一条原生 shell 动作读取入口和带文件前缀的多行正文', () => {
  const sample = {
    ...clause,
    path: '/plugin/rules.md',
    body: 'First paragraph.\n\nSecond paragraph.',
  };
  const action = result(
    'writer',
    'exec_command',
    {
      cmd: 'd=/plugin\ncat "$d/skills/source-guidance/SKILL.md"\nrg -A 3 "First|Second" "$d/rules.md"',
    },
    'name: source-guidance\n/plugin/rules.md:First paragraph.\n/plugin/rules.md-\n/plugin/rules.md-Second paragraph.',
    'native',
  );
  const md = render([action, edit()], { modules: [{ ...moduleA, clauses: [sample] }] });
  assert.match(md, /指导 Skill 启动 · 已开始.*native/);
  assert.match(md, /正文送达 · 编辑前收到.*native[\s\S]*已读取正文.*native.*编辑前/);
});

test('只保留源码读取与最终报告时，交付发现仍成立，差异与版本保留未知', () => {
  const source = result('reviewer', 'Read', { file_path: 'a.js' }, '1\tbad()', 'source');
  const md = render([source, note]);
  assert.match(md, /已交付发现.*note[\s\S]*实际差异 · 未知.*source[\s\S]*版本证据 · 未知/);
  assert.doesNotMatch(render([{ ...hunk, actor: 'other' }, note]), /已交付发现/);
});
test('只读场内的简单重定向属于成功编辑，另一会话的失败尝试不能取得归属', () => {
  const failed = edit('other', 'failed', false);
  const shell = result('writer', 'Bash', { command: "printf 'v' > a.js" }, '', 'redirect');
  const md = render([failed, shell], { workspace: '/trial', reviewOnly: true });
  assert.match(md, /只读失败[\s\S]*成功写入 · a.js.*redirect/);
  assert.match(md, /写入者 writer[\s\S]*首次成功编辑.*redirect/);
  assert.doesNotMatch(md, /### 写入者 other/);
});

test('官方新旧源码实现提醒均识别，用户及任意前缀不可冒充', () => {
  for (const timing of ['每个目标模块首次编辑', '首次可能创建或修改目标模块的操作']) {
    const text = `源码实现：实际写入者在${timing}前，按 /plugin/source-guidance/SKILL.md 读完适用正文。\n交付前按 /plugin/source-review/SKILL.md 审查本次最终差异。`;
    const hook = message('writer', 'developer', text, 'hook');
    assert.match(render([hook, edit()]), /请求提醒 · 已送达.*hook/);
    assert.doesNotMatch(
      render([message('writer', 'user', text, 'spoof'), edit()]),
      /请求提醒 · 已送达/,
    );
    assert.doesNotMatch(
      render([message('writer', 'developer', '引用：' + text, 'quote'), edit()]),
      /请求提醒 · 已送达/,
    );
  }
});

test('脚本正文证据不能从另一执行者借用', () => {
  const source = result(
    'reader',
    'Read',
    { file_path: '/trial/scaffold.mjs' },
    `import { writeFileSync } from 'node:fs'\nwriteFileSync(new URL('./a.js', import.meta.url), "new")`,
    'source',
  );
  const run = result('writer', 'Bash', { command: 'node scaffold.mjs' }, '', 'generator');
  const md = render([source, run, handoff, edit()], { workspace: '/trial' });
  assert.match(md, /写入者 writer[\s\S]*时序待核实.*generator/);
  assert.doesNotMatch(md, /脚本正文|写前已选|### 写入者 reader/);
});

test('只读审查保留未知生成器效果与命令证据', () => {
  const unknown = result(
    'root',
    'Bash',
    { command: 'cd /trial && node scaffold.mjs' },
    '',
    'generator',
  );
  const md = render([unknown], { workspace: '/trial', reviewOnly: true });
  assert.match(md, /只读判定 · 未知/);
  assert.match(md, /写入效果未知.*generator-call → generator/);
  assert.doesNotMatch(md, /未见已确认的工作区写入/);
});
