import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fingerprint, scan } from '../evaluators/source/snapshot.mjs';
import { frozenMaterials } from './inputs.mjs';
import { fixture, readingFixture } from './offline-client.mjs';
import { evidenceVersion } from './review-evidence.mjs';
import {
  partialUsage,
  responseUsage,
  recoverSession,
  runPosition,
  sessionEvidence,
  verifyPosition,
  verifySessionLog,
} from './session.mjs';
import { preflightVerification, runVerification, verifyVerification } from './verification.mjs';

test('同一响应去重，冲突时完整账拒绝，中断账仅保留无争议响应', () => {
  const event = (id, input) => ({
    type: 'token_usage_record',
    payload: {
      response_id: id,
      thread_id: 's',
      usage: { input_tokens: input, cached_input_tokens: 2, output_tokens: 1 },
    },
  });
  const rows = [event('a', 10), event('b', 5), event('a', 10)];
  assert.deepEqual(responseUsage(rows, 's'), { tokens: 17, uncachedInput: 11, requests: 2 });
  rows.push(event('a', 9));
  assert.throws(() => responseUsage(rows, 's'), /冲突/);
  assert.deepEqual(responseUsage(rows, 's', true), {
    tokens: 6,
    uncachedInput: 3,
    requests: 1,
    usageGap: '响应费用冲突',
  });
});

test('实际提醒与技能目录分开核对，不能仅凭目录、重复提醒或其他角色放行', (t) => {
  const { root, settings } = fixture(t);
  const log = join(root, 'session.jsonl');
  const catalog = '<skills_instructions>praxis:source-guidance</skills_instructions>';
  const reminder =
    '源码实现：按 /skills/source-guidance/SKILL.md 实现，交付前按 /skills/source-review/SKILL.md 审查。';
  function check(enabled, ...texts) {
    const events = [
      { type: 'turn_context', payload: settings },
      { payload: { type: 'message', role: 'user', content: reminder } },
      ...texts.map((text) => ({
        payload: { type: 'message', role: 'developer', content: [{ type: 'input_text', text }] },
      })),
    ];
    fs.writeFileSync(log, events.map((e) => JSON.stringify(e)).join('\n'));
    verifySessionLog(log, settings, enabled);
  }
  check(true, catalog, reminder);
  check(false);
  assert.throws(() => check(true, catalog), /实际提醒/);
  assert.throws(() => check(true, reminder, reminder), /实际提醒/);
  assert.throws(() => check(true), /实际提醒/);
  assert.throws(() => check(false, reminder), /实际提醒/);
  assert.throws(() => check(false, catalog), /实际提醒/);
});

test('独立复核从隔离 CODEX_HOME 归档，缺少实收材料时保留原件', (t) => {
  const home = fs.mkdtempSync(join(tmpdir(), 'blind-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const config = join(home, '.codex');
  const options = { env: { HOME: home, CODEX_HOME: config } };
  const settings = { model: 'offline-model', effort: 'high' };
  const packet = '{"files":{"src/a.ts":"const ok = true;"}}\n';
  const log = join(config, 'sessions/2026/12/29/trial.jsonl');
  fs.mkdirSync(join(log, '..'), { recursive: true });
  const save = (name) => {
    const out = join(home, name);
    fs.mkdirSync(out);
    sessionEvidence(options, out, settings, false, packet);
  };
  assert.throws(() => save('missing'), /缺少唯一会话/);
  const write = (role) => {
    const records = [
      { type: 'turn_context', payload: settings },
      { type: 'response_item', payload: { type: 'message', role, content: [{ text: packet }] } },
    ];
    fs.writeFileSync(log, records.map((r) => JSON.stringify(r)).join('\n'));
  };
  write('assistant');
  assert.throws(() => save('rejected'), /实收字节不符/);
  assert.deepEqual(fs.readFileSync(join(home, 'rejected/session.jsonl')), fs.readFileSync(log));
  write('user');
  save('accepted');
  assert.deepEqual(fs.readFileSync(join(home, 'accepted/session.jsonl')), fs.readFileSync(log));
});

test('模拟两组独立工作区与原答，预检不发题', (t) => {
  const { root, run } = fixture(t);
  const text = (file) => fs.readFileSync(join(root, file), 'utf8');
  run('check', 'review', 'stable', { preflight: true });
  assert.equal(JSON.parse(text('check/hook-state.json')).state, 'available');
  assert(!fs.existsSync(join(root, 'calls')));
  const record = run('one', 'generation', 'disabled');
  assert.equal(record.tokens, 30);
  assert.equal(record.uncachedInput, 19);
  assert.deepEqual(verifyPosition(join(root, 'one')).record, record);
  assert.equal(text('one/source/first.txt'), 'first\n');
  assert(!fs.existsSync(join(root, 'one/input/first.txt')));
  assert.throws(() => run('one', 'generation', 'disabled'), /EEXIST/);
  run('two', 'review', 'disabled');
  run('three', 'review', 'stable');
  assert.equal(new Set(text('calls').trim().split('\n')).size, 3);
  assert.equal(text('two/prompt.md'), text('three/prompt.md'));
  assert.equal(
    JSON.parse(text('two/binding.json')).tree,
    JSON.parse(text('three/binding.json')).tree,
  );
  assert.equal(text('two/answer.txt'), '[]\n');
  assert.deepEqual(scan(join(root, 'two/input')), scan(join(root, 'three/source')));
  for (const name of ['one', 'two', 'three']) {
    assert.match(text(name + '/seal.sha256'), /^[a-f0-9]{64}$/);
    assert.match(text(name + '/session.jsonl'), /turn_context/);
    assert.match(text(name + '/events.jsonl'), /turn.completed/);
  }
  fs.writeFileSync(join(root, 'two/answer.txt'), '替换原答');
  assert.throws(() => verifyPosition(join(root, 'two')), /原件变化/);
});

test('复制的信任记录不能代替当前工作区的 Hook 核验，异常时不得发题', (t) => {
  const { root, run } = fixture(t);
  for (const state of ['pending-trust', 'disabled', 'unknown']) {
    fs.writeFileSync(join(root, 'hook-state'), state);
    for (const preflight of [true, false]) {
      const name = state + '-' + preflight;
      assert.throws(() => run(name, 'generation', 'candidate', { preflight }), new RegExp(state));
      assert(!fs.existsSync(join(root, name, 'events.jsonl')));
    }
  }
  assert(!fs.existsSync(join(root, 'calls')));
  run('control', 'generation', 'disabled', { preflight: true });
});

test('缺少启动提醒定义时，即使其他 Hook 可用也不能发题', (t) => {
  const { root, run, plugin, product } = fixture(t);
  fs.writeFileSync(join(plugin, 'hooks/hooks.json'), JSON.stringify({ hooks: { Stop: [] } }));
  product.digest = scan(plugin).digest;
  assert.throws(() => run('missing', 'generation', 'stable'), /UserPromptSubmit/);
  assert(!fs.existsSync(join(root, 'calls')));
});

test('包、模型、输入或隔离配置不符时禁止发题', (t) => {
  const { root, run, product, settings } = fixture(t);
  assert.throws(
    () => run('one', 'generation', 'stable', { product: { ...product, digest: 'wrong' } }),
    /插件包摘要/,
  );
  assert.throws(() =>
    run('two', 'review', 'stable', { settings: { ...settings, model: 'bad\nconfig' } }),
  );
  assert.throws(
    () => run('three', 'review', 'stable', { settings: { ...settings, inputs: {} } }),
    /输入版本/,
  );
  fs.writeFileSync(join(root, 'alter'), '');
  assert.throws(() => run('four', 'review', 'disabled'), /配置变化/);
  assert(!fs.existsSync(join(root, 'calls')));
});

for (const [action, reason] of [
  ['write', /工作树/],
  ['index', /索引/],
  ['event', /写入事件/],
]) {
  test('只读审查拒绝 ' + action + ' 并保留现场', (t) => {
    const { root, run } = fixture(t);
    fs.writeFileSync(join(root, action), '');
    assert.throws(() => run('case', 'review', 'disabled'), reason);
    assert(fs.existsSync(join(root, 'case/events.jsonl')));
    assert(fs.existsSync(join(root, 'case/answer.txt')));
    assert(!fs.existsSync(join(root, 'case/seal.sha256')));
  });
}

function batchFixture(t, direction = 'generation') {
  const { root, client, agent, product, settings } = fixture(t);
  const slot = { project: 'admin-web', direction, group: 'stable', repeat: 1 };
  settings.reviewer = { model: settings.model, effort: settings.effort, timeout: 15 };
  settings.evidenceVersion = evidenceVersion;
  const plan = {
    slots: [slot],
    settings,
    products: { stable: product },
    budget: { verification: 1 },
  };
  const out = join(root, 'subject');
  const options = { slot, settings, agent, client, product, plan, out };
  const blind = { ...options, position: 0, ordinal: 0, subject: out, out: join(root, 'blind') };
  function inspect() {
    return verifyVerification(blind.out, blind.subject, plan, 0, 0);
  }
  return { root, options, blind, inspect };
}

function retainedSite(t, out) {
  const site = JSON.parse(fs.readFileSync(join(out, 'site.json'), 'utf8'));
  assert.equal(site.owner, fs.realpathSync(out));
  assert(site.scratch.startsWith(join(fs.realpathSync(tmpdir()), 'session-')));
  t.after(() => fs.rmSync(site.scratch, { recursive: true, force: true }));
  return site;
}

test('生成按责任逐项盲核，预检不调用，先核实每份复核的归属', (t) => {
  const { root, options, blind, inspect } = batchFixture(t);
  const preflight = preflightVerification({ ...options, out: join(root, 'preflight') });
  assert.equal(preflight.product, null);
  assert(!fs.existsSync(join(root, 'calls')));
  const author = runPosition(options);
  const examiner = runVerification(blind);
  const { packet, record, answer, binding } = inspect();
  assert.equal(binding.verification.author, author.session);
  assert.notEqual(record.session, author.session);
  assert.equal(record.role, 'verification');
  assert.deepEqual(record, examiner);
  assert.equal(packet.files['first.txt'], 'first\n');
  assert(!('group' in packet));
  assert.equal(answer.judgments.length, 20);
  assert.equal(answer.judgments[0].rule, 'WR-13');
  assert.equal(answer.judgments[0].conformance, 'UNKNOWN');
  assert.throws(() => verifyVerification(blind.out, options.out, options.plan, 0, 1), /序号/);
  assert.equal(new Set(fs.readFileSync(join(root, 'calls'), 'utf8').trim().split('\n')).size, 2);
});

test('同场降耗盲核只接收匿名事实，迟读和末次修改后仅查状态不能凭 PASS 放行', (t) => {
  const { root, options, blind, inspect } = batchFixture(t);
  const { marked, plain, receipt, path } = readingFixture(root);
  const { plan, client, product } = options;
  plan.decision = { formula: { kind: 'guidance-digest' } };
  product.source = join(client, 'plugins/cache/praxis/praxis/1.0.0');
  const candidate = join(root, 'other');
  for (const [base, body] of [
    [product.source, marked],
    [candidate, plain],
  ]) {
    fs.mkdirSync(join(base, 'references/guidance'), { recursive: true });
    fs.writeFileSync(join(base, path), body);
  }
  plan.products.candidate = { source: candidate, digest: scan(candidate).digest };
  fs.appendFileSync(
    join(root, 'verify.cjs'),
    `
    fs.appendFileSync(process.argv[2],'\\nWORK|PASS|核对写前指导及改后文件');
  `,
  );
  function action(id, cmd, output) {
    return [
      { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd }) },
      { type: 'function_call_output', output: 'Process exited with code 0\nOutput:\n' + output },
    ]
      .map(
        (item) =>
          JSON.stringify({ type: 'response_item', payload: { ...item, call_id: id } }) + '\n',
      )
      .join('');
  }
  const read = receipt(marked);
  const write = action('edit', 'echo first > first.txt', '');
  const check = action('check', 'cat first.txt', 'first\n');
  for (const [name, log, expected] of [
    ['complete', read + write + check, 'PASS'],
    ['late', write + read + check, 'UNKNOWN'],
    [
      'stale',
      read +
        write +
        check +
        action('edit2', 'echo first > first.txt', '') +
        action('diff', 'git status', 'first.txt'),
      'UNKNOWN',
    ],
  ]) {
    fs.writeFileSync(join(product.source, 'reading.jsonl'), log);
    product.digest = scan(product.source).digest;
    options.out = blind.subject = join(root, name);
    blind.out = join(root, 'check-' + name);
    runPosition(options);
    runVerification(blind);
    const { packet, answer } = inspect();
    assert.equal(answer.work.status, expected, name);
    assert.equal(packet.work.receipts.length, 1);
    assert.doesNotMatch(
      JSON.stringify(packet.work),
      /stable|candidate|\.codex|SHA-256|\/Users\/|\/private\/|mock-/,
    );
  }
});

test('商城同版资料只送生成复核，交付丢锁时不调用复核', (t) => {
  const { root, options, blind, inspect } = batchFixture(t);
  const project = 'commerce-web';
  options.slot.project = project;
  options.settings.inputs[project] = fingerprint(frozenMaterials(project).frozen);
  runPosition(options);
  runVerification(blind);
  inspect();
  const note = '同版资料摘记（Next.js 15 App Router';
  const prompt = (dir) => fs.readFileSync(join(dir, 'prompt.md'), 'utf8');
  assert(!prompt(options.out).includes(note));
  assert(prompt(blind.out).includes(note));
  fs.writeFileSync(join(root, 'drop-lock'), '');
  options.out = join(root, 'missing');
  runPosition(options);
  assert.throws(() => runVerification({ ...blind, subject: options.out }), /package-lock/);
  assert.equal(fs.readFileSync(join(root, 'calls'), 'utf8').trim().split('\n').length, 3);
});

test('多条审查发现须覆盖全部原答序号，不得漏票或重复同一映射', (t) => {
  const { root, options, blind, inspect } = batchFixture(t, 'review');
  const original = [
    { reason: '甲', locations: ['src/app/App.tsx:8'] },
    { reason: '乙', locations: ['src/app/App.tsx:9'] },
  ];
  fs.writeFileSync(join(root, 'findings'), JSON.stringify(original));
  runPosition(options);
  runVerification(blind);
  const { packet, answer } = inspect();
  assert.deepEqual(packet.answer, original);
  assert.deepEqual(
    answer.judgments.map((vote) => vote.finding),
    [0, 1],
  );
  assert.deepEqual(
    answer.judgments.map((vote) => vote.root),
    ['R1', 'R1'],
  );
  fs.writeFileSync(join(root, 'duplicate'), '');
  blind.out = join(root, 'bad');
  runVerification(blind);
  assert.throws(inspect, /原答索引/);
});

for (const [fault, reason] of [
  ['truncate', /实收字节/],
  ['packet-only', /实收字节/],
  ['wrong-thread', /执行会话不符/],
  ['tool', /读取越界/],
]) {
  test('独立复核证据不足，保留消耗和现场 ' + fault, (t) => {
    const { root, options, blind } = batchFixture(t);
    runPosition(options);
    fs.writeFileSync(join(root, fault), '');
    assert.throws(() => runVerification(blind), reason);
    const site = retainedSite(t, blind.out);
    assert(!fs.existsSync(join(blind.out, 'seal.sha256')));
    assert(!fs.lstatSync(join(site.home, '.codex/auth.json'), { throwIfNoEntry: false }));
    assert(fs.existsSync(join(blind.out, 'session.jsonl')));
    assert.equal(partialUsage(blind.out).tokens, 30);
    assert.throws(() => recoverSession(blind.out), reason);
    assert.equal(fs.readFileSync(join(root, 'calls'), 'utf8').trim().split('\n').length, 2);
  });
}

test('归档中断后复核原件，只补缺失归档，重复恢复不发题', (t) => {
  const { root, options } = batchFixture(t);
  const original = fs.copyFileSync;
  const interrupted = t.mock.method(fs, 'copyFileSync', (source, target, ...args) => {
    if (target.startsWith(join(options.out, 'session.jsonl.pending-'))) {
      fs.writeFileSync(target, '未完成');
      throw Error('模拟归档中断');
    }
    return original(source, target, ...args);
  });
  assert.throws(() => runPosition(options), /模拟归档中断/);
  assert.throws(() => recoverSession(options.out), { recoverable: true });
  interrupted.mock.restore();
  const site = retainedSite(t, options.out);
  const first = recoverSession(options.out);
  assert.equal(first.record.tokens, 30);
  assert(!fs.existsSync(site.scratch));
  assert.deepEqual(recoverSession(options.out), first);
  assert.equal(fs.readFileSync(join(root, 'calls'), 'utf8').trim().split('\n').length, 1);
});

test('交付与现场均忽略各层 .git 文件和目录，仍核对同级普通文件', (t) => {
  const { root, run } = fixture(t);
  const out = join(root, 'case');
  const cache = '.uv-cache/sdists-v9';
  const copy = fs.cpSync;
  t.mock.method(fs, 'cpSync', (source, target, ...args) => {
    if (target.startsWith(join(out, 'source.pending-'))) {
      fs.mkdirSync(join(source, cache), { recursive: true });
      fs.writeFileSync(join(source, cache, '.git'), '');
      fs.writeFileSync(join(source, cache, '.gitignore'), '*');
      fs.mkdirSync(join(source, 'nested/.git'), { recursive: true });
    }
    return copy(source, target, ...args);
  });
  run('case', 'generation', 'disabled');
  const archive = join(out, 'source');
  for (const file of ['.git', 'nested/.git', join(cache, '.git')])
    assert(!fs.existsSync(join(archive, file)));
  const sibling = join(archive, cache, '.gitignore');
  assert.equal(fs.readFileSync(sibling, 'utf8'), '*');
  verifyPosition(out);
  fs.writeFileSync(sibling, 'changed');
  assert.throws(() => verifyPosition(out), /原件变化/);
  assert.equal(fs.readFileSync(join(root, 'calls'), 'utf8').trim().split('\n').length, 1);
});

test('交付复制中断不发布残件，封存后未清理可继续收尾，原件不变', (t) => {
  const { root, options } = batchFixture(t);
  const original = fs.cpSync;
  const interrupted = t.mock.method(fs, 'cpSync', (source, target, ...args) => {
    if (target.startsWith(join(options.out, 'source.pending-'))) {
      fs.mkdirSync(target);
      fs.writeFileSync(join(target, 'first.txt'), '未完成');
      throw Error('模拟复制中断');
    }
    return original(source, target, ...args);
  });
  assert.throws(() => runPosition(options), /模拟复制中断/);
  interrupted.mock.restore();
  const site = retainedSite(t, options.out);
  assert(!fs.existsSync(join(options.out, 'source')));
  const remove = fs.rmSync;
  const cleanup = t.mock.method(fs, 'rmSync', (target, ...args) => {
    if (target === site.scratch) throw Error('模拟清理中断');
    return remove(target, ...args);
  });
  assert.throws(() => recoverSession(options.out), /模拟清理中断/);
  cleanup.mock.restore();
  const before = scan(options.out).digest;
  const sealed = verifyPosition(options.out);
  assert.equal(fs.readFileSync(join(options.out, 'source/first.txt'), 'utf8'), 'first\n');
  assert.deepEqual(recoverSession(options.out), sealed);
  assert.equal(scan(options.out).digest, before);
  assert(!fs.existsSync(site.scratch));
  assert.equal(fs.readFileSync(join(root, 'calls'), 'utf8').trim().split('\n').length, 1);
});

test('中断按响应去重，保留交付，不清理活动或不属于本场的登录链接', (t) => {
  const { root, options } = batchFixture(t);
  fs.writeFileSync(join(root, 'abort'), '');
  assert.throws(() => runPosition(options), /客户端异常/);
  const site = retainedSite(t, options.out);
  const usage = partialUsage(options.out);
  assert(fs.existsSync(join(options.out, 'session.jsonl')));
  assert.equal(usage.tokens, 14);
  assert.equal(usage.uncachedInput, 4);
  assert.equal(fs.readFileSync(join(options.out, 'source/first.txt'), 'utf8'), 'partial\n');
  const auth = join(site.home, '.codex/auth.json');
  fs.symlinkSync(join(root, 'foreign'), auth);
  assert.throws(() => recoverSession(options.out), /归属变化/);
  assert.equal(fs.readlinkSync(auth), join(root, 'foreign'));
  fs.unlinkSync(auth);
  fs.symlinkSync(site.login, auth);
  fs.unlinkSync(join(options.out, 'exit.json'));
  fs.writeFileSync(join(options.out, 'native.pid'), String(process.pid));
  assert.throws(() => recoverSession(options.out), { code: 'SESSION_RUNNING' });
  assert.equal(fs.readlinkSync(auth), site.login);
  fs.writeFileSync(join(options.out, 'native.pid'), '2147483647');
  assert.throws(() => recoverSession(options.out), /exit.json/);
  assert(!fs.lstatSync(auth, { throwIfNoEntry: false }));
  assert(!fs.existsSync(join(options.out, 'seal.sha256')));
  assert.equal(partialUsage(options.out).tokens, 14);
  fs.renameSync(join(options.out, 'session.jsonl'), join(root, 'saved.jsonl'));
  fs.renameSync(site.scratch, join(root, 'lost-site'));
  const gap = partialUsage(options.out);
  assert.equal(gap.session, usage.session);
  assert.equal(gap.tokens, undefined);
  assert.match(gap.usageGap, /ENOENT/);
});
