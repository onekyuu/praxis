import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { readSeal } from '../evaluators/source/batch.mjs';
import { fingerprint, scan, sha256 } from '../evaluators/source/snapshot.mjs';
import { scoringCriteria } from './calibration.mjs';
import { fixture } from './offline-client.mjs';
import { compareReadings } from './readings.mjs';
import { batchReport, checkMeasurement, scorePosition } from './report.mjs';
import { evidenceVersion } from './review-evidence.mjs';
import { runVerification } from './verification.mjs';

function pair(t, direction) {
  const { root, run, product, settings, client, agent } = fixture(t);
  Object.assign(settings, {
    reviewer: { model: settings.model, effort: settings.effort, timeout: 15 },
    permissions: 'offline',
    tools: 'offline',
    analyzer: 'offline',
    evidenceVersion,
    criteria: scoringCriteria(),
  });
  const slots = ['disabled', 'stable'].map((group) => ({
    project: 'admin-web',
    group,
    direction,
    repeat: 1,
  }));
  const plan = {
    purpose: 'baseline',
    slots,
    settings,
    products: { stable: product },
    budget: { verification: 1 },
  };
  const ledger = { entries: [], registration: fingerprint(plan), humanSeconds: 1 };
  const state = {
    ledger,
    scores: {},
    phase: 'complete',
    startedAt: '2026-01-01T00:00:00.000Z',
    endedAt: '2026-01-01T00:01:00.000Z',
  };
  async function collect(position) {
    const slot = slots[position];
    const author = run('slot-' + position, direction, slot.group);
    const reviewer = runVerification({
      slot,
      agent,
      client,
      plan,
      ordinal: 0,
      position,
      subject: join(root, 'slot-' + position),
      out: join(root, 'verification-' + position + '-0'),
    });
    for (const record of [author, reviewer])
      ledger.entries.push({ ...record, position, ordinal: 0, status: 'complete' });
    state.scores[position] = await scorePosition(root, plan, position);
  }
  return { root, collect, plan, state };
}

test('独立复核逐项评分，单项退步阻止达标，复算不调用客户端或覆盖原件', async (t) => {
  const { root, collect, plan, state } = pair(t, 'review');
  const locations = ['src/theme.css:39', 'src/theme.css:45', 'src/pages/staff/Staff.tsx:33'];
  fs.writeFileSync(
    join(root, 'findings'),
    JSON.stringify([{ reason: '全局样式只供人员页使用', locations }]),
  );
  fs.appendFileSync(
    join(root, 'verify.cjs'),
    `
    if (packet.answer.length) fs.writeFileSync(process.argv[2],
      '0|match|R1|' + packet.answer[0].locations.join(',') + '|样式归属|单一消费者|维护分散|不含共享主题|-|-');
  `,
  );
  await collect(0);
  fs.writeFileSync(join(root, 'findings'), '[]');
  await collect(1);
  const before = scan(root).digest;
  assert.deepEqual(await scorePosition(root, plan, 1), state.scores[1]);
  const report = await batchReport(root, plan, state);
  assert.deepEqual(report.outcome, {
    completed: true,
    qualityMet: false,
    goalMet: false,
    adopted: false,
  });
  assert.equal(report.comparisons[0].pairs[0].changes[0].reason, 'HIT → MISS');
  assert.equal(
    report.comparisons[0].pairs[0].changes.filter((row) => row.status === '退步').length,
    1,
  );
  assert.equal(report.usage.fresh.sessions, 4);
  assert.equal(report.usage.fresh.tokens, 120);
  assert.equal(report.positions[0].process.verificationPackets.length, 1);
  assert.equal(report.contrasts[0].uncachedInputSaved, 0);
  assert.equal(report.elapsedSeconds, 60);
  assert.equal(
    report.sessionSeconds,
    state.ledger.entries.reduce((sum, row) => sum + row.seconds, 0),
  );
  assert.deepEqual(report.contrasts[0].uncachedInput, { disabled: 19, stable: 19 });
  assert.equal((await batchReport(root, plan, { ...state, phase: 'legacy' })).verified.length, 2);
  assert.equal(scan(root).digest, before);
  fs.appendFileSync(join(root, 'verification-1-0/answer.txt'), 'changed');
  const damaged = await batchReport(root, plan, state);
  assert.equal(damaged.outcome.completed, false);
  assert.equal(damaged.comparisons.length, 0);
  assert.equal(damaged.usage.fresh.sessions, 4);
  assert.match(damaged.blockers.join(' '), /位置 1 核验失败/);
  const score = join(root, 'score-0/results');
  fs.appendFileSync(score + '.json', ' ');
  fs.writeFileSync(score + '.sha256', sha256(fs.readFileSync(score + '.json')));
  await assert.rejects(scorePosition(root, plan, 0), /评分结果或依据已变化/);
  const rewritten = await batchReport(root, plan, state);
  assert.match(rewritten.blockers.join(' '), /位置 0 核验失败/);
});

test('生成缺少校准不授予质量结论，中断保留实际费用和原计划分母', async (t) => {
  const { root, collect, plan, state } = pair(t, 'generation');
  await collect(0);
  const result = readSeal(join(root, 'score-0'), 'results');
  assert.equal(result.rows.length, 20);
  assert(result.rows.every((row) => row.status === 'UNKNOWN'));
  state.phase = 'stopped';
  state.ledger.entries.push({
    session: 'partial',
    position: 1,
    role: 'generation',
    status: 'interrupted',
    reused: false,
    tokens: 6,
    uncachedInput: 3,
    seconds: 1,
    toolEvents: 1,
  });
  const report = await batchReport(root, plan, state);
  assert.equal(report.lowerBound, true);
  assert.deepEqual(report.progress.groups, { completed: 0, planned: 1 });
  assert.deepEqual(report.progress.verification, { completed: 1, planned: 2 });
  assert.deepEqual(report.progress.subjects, { completed: 1, planned: 2 });
  assert.equal(report.usage.fresh.tokens, 66);
  assert.equal(report.comparisons.length, 0);
  assert.equal(report.outcome.goalMet, null);
});

test('只替换同一工具原文内逐字核实的共同正文，标题、错误来源与缺段不能代替实收', (t) => {
  const { root } = fixture(t);
  const path = 'references/guidance/design.md';
  const heading = '### F08';
  const body = '完整正文';
  const marker = '> 正文 SHA-256：\x60' + sha256(body) + '\x60\n\n';
  const plain = heading + '\n\n' + body;
  const marked = heading + '\n\n' + marker + body;
  const vocabulary = join(root, 'vocab');
  fs.writeFileSync(vocabulary, '');
  // 模拟外部分词器以固定值检查实际交付的两份输入，不测量或依赖本机词表。
  fs.writeFileSync(
    join(root, 'python3'),
    `#!/usr/bin/env node
    const fs = require('node:fs');
    const texts = JSON.parse(fs.readFileSync(0));
    if (texts[0] === 'test') console.log('[1]');
    else {
      fs.writeFileSync(__dirname + '/counted', JSON.stringify(texts));
      console.log('[105, 69, 102, 65]');
    }
  `,
    { mode: 0o700 },
  );
  const plan = {
    purpose: 'tuning',
    products: {},
    measurement: { kind: 'guidance-digest', vocabulary },
  };
  const sides = ['stable', 'candidate'].map((group, position) => {
    const source = join(root, group);
    fs.mkdirSync(join(source, 'references/guidance'), { recursive: true });
    fs.writeFileSync(join(source, path), position ? plain : marked);
    plan.products[group] = { source, digest: scan(source).digest };
    fs.mkdirSync(join(root, 'slot-' + position));
    return { position, group, usage: [{ session: group }] };
  });
  function log(position, output, file = path) {
    const rows = [
      {
        type: 'function_call',
        name: 'exec_command',
        arguments: JSON.stringify({ cmd: 'cat /plugin/' + file }),
      },
      { type: 'function_call_output', output: 'Process exited with code 0\nOutput:\n' + output },
    ].map((payload) =>
      JSON.stringify({ type: 'response_item', payload: { ...payload, call_id: 'a' } }),
    );
    fs.writeFileSync(join(root, 'slot-' + position, 'session.jsonl'), rows.join('\n'));
  }
  checkMeasurement(plan);
  log(0, marked);
  log(1, heading);
  assert.deepEqual(compareReadings(root, plan, sides).shared, []);
  log(1, plain, 'another.md');
  assert.deepEqual(compareReadings(root, plan, sides).shared, []);
  const continuation = [heading + '\n', body].flatMap((part, index) => {
    const line = index ? 3 : 1;
    const numbered = part
      .split('\n')
      .map((value, offset) => line + offset + '\t' + value)
      .join('\n');
    return [
      {
        type: 'function_call',
        name: 'exec_command',
        arguments: JSON.stringify({ cmd: 'nl /plugin/' + path }),
      },
      { type: 'function_call_output', output: 'Process exited with code 0\nOutput:\n' + numbered },
    ].map((payload) =>
      JSON.stringify({ type: 'response_item', payload: { ...payload, call_id: String(index) } }),
    );
  });
  fs.writeFileSync(join(root, 'slot-1/session.jsonl'), continuation.join('\n'));
  const split = compareReadings(root, plan, sides);
  assert.deepEqual(split.candidate.receipts[0].refs, [2, 4]);
  assert.equal(split.candidate.net, null);
  log(1, plain);
  const measurement = compareReadings(root, plan, sides);
  assert.equal(measurement.shared.length, 1);
  assert.equal(measurement.stable.net, 36);
  assert.equal(measurement.candidate.net, 37);
  const input = JSON.parse(fs.readFileSync(join(root, 'counted')));
  assert.deepEqual(
    input,
    [marked, plain, marked, plain].map((s) => 'Process exited with code 0\nOutput:\n' + s),
  );
  function wrapped(output) {
    const rows = [
      {
        type: 'response_item',
        payload: { type: 'custom_tool_call', name: 'exec', call_id: 'outer', input: 'tool' },
      },
      {
        type: 'event_msg',
        payload: {
          type: 'item_completed',
          item: {
            type: 'CommandExecution',
            id: 'cat',
            status: 'completed',
            exit_code: 0,
            command: ['/bin/sh', '-c', 'cat /plugin/' + path],
            aggregated_output: plain,
          },
        },
      },
      {
        type: 'response_item',
        payload: {
          type: 'custom_tool_call_output',
          call_id: 'outer',
          output: [{ text: JSON.stringify({ output }) }],
        },
      },
    ];
    fs.writeFileSync(
      join(root, 'slot-1/session.jsonl'),
      rows.map((row) => JSON.stringify(row)).join('\n'),
    );
    return compareReadings(root, plan, sides);
  }
  assert.deepEqual(wrapped(heading).shared, []);
  assert.equal(wrapped(plain).candidate.net, 37);
  fs.appendFileSync(join(root, 'candidate', path), '内容变化');
  assert.throws(() => checkMeasurement(plan), /计量包/);
});
