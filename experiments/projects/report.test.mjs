import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { readSeal } from '../evaluators/source/batch.mjs';
import { fingerprint, scan, sha256 } from '../evaluators/source/snapshot.mjs';
import { scoringCriteria } from './calibration.mjs';
import { requiredPositions } from './coverage.mjs';
import { projects } from './inputs.mjs';
import { fixture, readingFixture } from './offline-client.mjs';
import { compareReadings, guidanceSavings, workEvidence } from './readings.mjs';
import { batchReport, checkMeasurement, pairStop, scorePosition } from './report.mjs';
import { evidenceVersion } from './review-evidence.mjs';
import { runVerification } from './verification.mjs';

function pair(t, direction, singleSide) {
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
  if (singleSide) {
    const expected = requiredPositions(slots[0]);
    const calibration = Object.fromEntries(
      expected.map(({ rule }) => [rule, { paired: true, observed: ['PASS', 'FAIL'] }]),
    );
    calibration[singleSide] = { paired: false, observed: ['PASS'] };
    plan.coverage = [
      {
        project: 'admin-web',
        direction,
        expected,
        calibration,
        conditional: ['MOD-21'],
        observations: ['WR-01'],
        processOnly: ['FLOW-01'],
        gaps: [],
      },
    ];
  }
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

test('单侧校准如实列示，完整空答仍记漏报，无关条件不加入比较', async (t) => {
  const { root, collect, plan, state } = pair(t, 'review', 'UI-25');
  await collect(0);
  await collect(1);
  const report = await batchReport(root, plan, state);
  const group = report.comparisons[0];
  assert.deepEqual(report.coverage, plan.coverage);
  assert.equal(group.pairs[0].changes[0].reason, 'MISS');
  assert.deepEqual(group.baseline[0].counts, group.candidate[0].counts);
  assert.equal(group.pairs[0].changes[0].status, '保持');
  assert.equal(group.baseline[0].counts.UNKNOWN, 0);
  assert.equal(group.candidate[0].counts.UNKNOWN, 0);
  assert.equal(group.pairs[0].changes.length, plan.coverage[0].expected.length);
  assert(group.pairs[0].changes.some((row) => row.status === '保持'));
  assert.equal(report.outcome.qualityMet, true);
  assert.equal(report.outcome.adopted, false);
});

test('同一份正式盲核答卷可逐根判断，辅助引用仍按原答统计', async (t) => {
  const { root, collect, plan, state } = pair(t, 'review');
  const locations = [
    'src/theme.css:39',
    'src/pages/staff/PersonEditor.tsx:14',
    'src/pages/staff/Staff.tsx:79',
  ];
  fs.appendFileSync(
    join(root, 'verify.cjs'),
    `
    fs.writeFileSync(process.argv[2], [
      '0|match|R1|sufficient|人员页专用样式|只被一页消费|维护分散|核心行已标明定义与所属页|-|-',
      '0|match|R6|partial|两处印字政策|同一职责|可能分叉|未覆盖提交时检查|-|-'
    ].join('\\n'));
  `,
  );
  for (const i of [0, 1]) {
    const extra = i ? [] : ['src/theme.css:45', 'src/pages/staff/Staff.tsx:33'];
    fs.writeFileSync(
      join(root, 'findings'),
      JSON.stringify([
        { reason: '人员页样式放在全局且印字政策重复', locations: [...locations, ...extra] },
      ]),
    );
    await collect(i);
  }
  const report = await batchReport(root, plan, state);
  const changes = report.comparisons[0].pairs[0].changes;
  const layout = changes[0],
    policy = changes[5];
  assert.equal(layout.status, '保持');
  assert.match(layout.reason, /HIT → LOCATED/);
  assert.equal(policy.reason, 'LOCATED');
  assert.equal(report.usage.fresh.sessions, 4);
  assert.equal(report.outcome.qualityMet, true);
  const score = readSeal(join(root, 'score-1'), 'results');
  assert.deepEqual([score.rows[0].findings, score.rows[5].findings], [[0], [0]]);
  assert.equal(score.rows[0].sufficient, true);
  assert.notEqual(score.rows[5].sufficient, true);
});

test('整对执行条件缺证时观察也停派，恢复与报告均不归因于产品', async (t) => {
  const { root, collect, plan, state } = pair(t, 'review');
  plan.decision = { mode: 'observe', formula: { kind: 'observation' } };
  plan.settings.tools = '';
  state.ledger.registration = fingerprint(plan);
  await collect(0);
  assert.equal(pairStop(root, plan, state, 0), undefined);
  await collect(1);
  const result = pairStop(root, plan, state, 1);
  assert.match(result.stop, /tools 缺证/);
  assert.deepEqual(pairStop(root, plan, state), result);
  const report = await batchReport(root, plan, state);
  assert.equal(report.comparisons[0].pairs[0].reason, result.stop);
  assert.equal(report.outcome.qualityMet, null);
  assert.equal(report.outcome.goalMet, null);
});

test('缺校准或冻结清单与评分不符时不发布结果', async (t) => {
  const { collect, root, plan } = pair(t, 'review', 'UI-25');
  const check = plan.coverage[0];
  check.calibration['UI-25'] = null;
  await assert.rejects(collect(0), /缺少适用校准/);
  check.expected.pop();
  await assert.rejects(collect(1), /评分责任与登记不符/);
  for (const i of [0, 1]) assert(!fs.existsSync(join(root, 'score-' + i)));
});

test('独立复核逐项评分，单项退步阻止达标，复算不调用客户端或覆盖原件', async (t) => {
  const { root, collect, plan, state } = pair(t, 'review', 'RE-09');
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
  assert.deepEqual(report.coverage[0].conditional, ['MOD-21']);
  assert(!report.blockers.some((reason) => reason.includes('MOD-21')));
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
  const cutoff = await batchReport(root, plan, {
    ...state,
    phase: 'stopped',
    stop: { scored: [0] },
  });
  assert.equal(cutoff.positions[1].diagnostic, true);
  assert.equal(cutoff.usage.fresh.sessions, 4);
  assert.equal(cutoff.comparisons.length, 0);
  assert.equal(cutoff.outcome.goalMet, null);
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
  const {
    plugin,
    path,
    heading,
    body,
    plain,
    marked,
    receipt,
    measurement: config,
  } = readingFixture(root);
  const plan = {
    purpose: 'tuning',
    products: {},
    measurement: config,
  };
  const sides = ['stable', 'candidate'].map((group, position) => {
    const source = join(root, group);
    fs.mkdirSync(join(source, 'references/guidance'), { recursive: true });
    fs.writeFileSync(join(source, path), position ? plain : marked);
    plan.products[group] = { source, digest: scan(source).digest, version: '1.0.0' };
    fs.mkdirSync(join(root, 'slot-' + position));
    fs.writeFileSync(
      join(root, 'slot-' + position, 'site.json'),
      JSON.stringify({ home: '/fixture', work: '/work' }),
    );
    return { position, group, usage: [{ session: group }] };
  });
  function log(position, output, file) {
    fs.writeFileSync(join(root, 'slot-' + position, 'session.jsonl'), receipt(output, file));
  }
  checkMeasurement(plan);
  const actions = [
    ["mkdir -p src\ncat > src/new.ts <<'EOF'\ncode\nEOF", '', 0],
    ['sed -n 1p repeat.ts', 'return value;', 0],
    ['node --test && npm run build', 'build failed', 1],
  ].flatMap(([cmd, output, code], i) =>
    [
      { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd }) },
      {
        type: 'function_call_output',
        output: 'Process exited with code ' + code + '\nOutput:\n' + output,
      },
    ].map((item) =>
      JSON.stringify({ type: 'response_item', payload: { ...item, call_id: String(i) } }),
    ),
  );
  fs.writeFileSync(join(root, 'slot-0/session.jsonl'), actions.join('\n'));
  const files = new Map([
    ['repeat.ts', 'return value;\nreturn value;'],
    ['src/new.ts', 'code'],
  ]);
  const evidence = workEvidence(
    join(root, 'slot-0'),
    plan,
    { group: 'stable', direction: 'generation' },
    'a',
    files,
    new Map([['deleted.ts', 'old']]),
  );
  assert(evidence.changed.includes('deleted.ts'));
  assert.equal(evidence.writes[0].at, 1);
  assert.equal(evidence.writes[0].uncertain, true);
  assert.deepEqual(evidence.inspections, []);
  assert.equal(evidence.lookups.at(-1).success, false);
  assert.deepEqual(evidence.lookups.at(-1).operations, ['node --test', 'npm run build']);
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
        arguments: JSON.stringify({ cmd: 'nl ' + plugin + '/' + path }),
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
  const absolute = 'cat ' + plugin + '/' + path;
  function wrapped(output, cmd = absolute, thread = 'candidate', otherCommand) {
    const rows = [
      {
        type: 'response_item',
        payload: { type: 'custom_tool_call', name: 'exec', call_id: 'outer', input: 'tool' },
      },
      {
        type: 'event_msg',
        payload: {
          type: 'item_completed',
          thread_id: thread,
          item: {
            type: 'CommandExecution',
            id: 'cat',
            cwd: plugin + '/references/guidance',
            status: 'completed',
            exit_code: 0,
            command: ['/bin/sh', '-c', cmd],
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
    if (otherCommand) {
      const extra = structuredClone(rows[1]);
      extra.payload.item.id = 'second';
      extra.payload.item.command[2] = otherCommand;
      rows.splice(2, 0, extra);
    }
    fs.writeFileSync(
      join(root, 'slot-1/session.jsonl'),
      rows.map((row) => JSON.stringify(row)).join('\n'),
    );
    return compareReadings(root, plan, sides);
  }
  assert.deepEqual(wrapped(heading).shared, []);
  assert.equal(wrapped(plain).candidate.net, 37);
  const cd = "cd '" + plugin + "/references/guidance' && ";
  const relative = cd + 'cat design.md';
  assert.equal(wrapped(plain, relative).candidate.net, 37);
  assert.equal(wrapped(plain, cd + 'cat "design.md"').candidate.net, 37);
  assert.equal(wrapped(plain, cd + "cat 'design.md'").candidate.net, 37);
  assert.equal(
    wrapped(plain, relative + ' && cat ' + plugin + '/skills/source-review/SKILL.md').candidate.net,
    37,
  );
  const mixed = "cat /other/design.md && sed -n '99999p' design.md";
  assert.deepEqual(wrapped(plain, cd + mixed).shared, []);
  assert.deepEqual(wrapped(plain, mixed).shared, []);
  assert.deepEqual(wrapped(plain, '/bin/' + mixed).shared, []);
  assert.deepEqual(wrapped(plain, cd + "sed -n '1r /other/design.md' design.md").shared, []);
  assert.deepEqual(
    wrapped(plain, cd + mixed.replace('/other/design.md', '../../../outside.md')).shared,
    [],
  );
  assert.deepEqual(
    wrapped(plain, cd + mixed.replace('/other/design.md', '../../design.md')).shared,
    [],
  );
  assert.equal(wrapped(plain, relative + " && rg -n '^#{1,4} ' modules.md").candidate.net, 37);
  assert.equal(wrapped(plain, cd + "sed -n '1,2p;3,4p' design.md").candidate.net, 37);
  assert.deepEqual(wrapped(plain, relative.replace('/fixture', '/other')).shared, []);
  assert.deepEqual(wrapped(plain, absolute.replace('/fixture', '/other')).shared, []);
  assert.deepEqual(wrapped(plain, cd + 'cd /other && cat design.md').shared, []);
  assert.deepEqual(wrapped(plain, 'pwd && cd /other && cat design.md').shared, []);
  assert.equal(wrapped(plain, 'cat design.md').candidate.net, 37);
  assert.deepEqual(wrapped(plain, relative.replace('&&', ';')).shared, []);
  assert.deepEqual(wrapped(plain, relative, 'other').shared, []);
  assert.deepEqual(wrapped(plain, relative, 'candidate', 'cat /other/design.md').shared, []);
  assert.equal(wrapped(plain, relative, 'candidate', relative).candidate.net, 37);
  assert.deepEqual(wrapped(heading, relative).shared, []);
  fs.appendFileSync(join(root, 'candidate', path), '内容变化');
  assert.throws(() => checkMeasurement(plan), /计量包/);
});

const formula = { kind: 'guidance-digest', generation: 4000, review: 2700 };

function savingsPairs(direction, medians) {
  return projects.flatMap((project, i) =>
    [0, 100, -100].map((offset, index) => ({
      group: [project, direction, index + 1].join('/'),
      uncachedInputSaved: medians[i] + offset,
      guidance: { shared: ['F08'], stable: { net: 644 }, candidate: { net: 650 } },
    })),
  );
}

test('降耗按项目三轮中位数等权判定，两方向不得互抵或缩减分母', () => {
  const generation = savingsPairs('generation', [1000, 2000, 6000, 7000]);
  generation[1].uncachedInputSaved = 5500;
  const review = savingsPairs('review', [2700, 2700, 2700, 2700]);
  const pairs = [...generation, ...review];
  const result = guidanceSavings(pairs.toReversed(), formula);
  assert.equal(result.numericMet, true);
  assert.equal(result.generation.median, 4000);
  assert.equal(result.generation.total, 52400);
  assert.equal(result.generation.withoutBest, 45300);
  assert.equal(result.review.positiveProjects, 4);
  assert.equal(guidanceSavings(pairs, { ...formula, review: 2701 }).numericMet, false);
  assert.equal(guidanceSavings(pairs, { ...formula, generation: 4001 }).numericMet, false);
  assert.equal(guidanceSavings(pairs.slice(1), formula).numericMet, null);
  assert.equal(guidanceSavings([...pairs, pairs[0]], formula).numericMet, null);
  generation[0].uncachedInputSaved = 50000;
  generation[1].uncachedInputSaved = -22500;
  generation[2].uncachedInputSaved = -22500;
  const fragile = guidanceSavings(pairs, formula);
  assert.equal(fragile.generation.positiveProjects, 3);
  assert.equal(fragile.generation.withoutBest, 0);
  assert.equal(fragile.numericMet, false);
  generation[0].uncachedInputSaved = 0;
  assert.equal(guidanceSavings(pairs, formula).generation.total, 0);
  assert.equal(guidanceSavings(pairs, formula).numericMet, false);
});

test('两项目各两对非正才能由正收益项目数提前排除，重复和未来轮不计', () => {
  const pairs = savingsPairs('generation', [-100, -100, 9000, 10000]);
  const partial = [pairs[0], pairs[1], pairs[3]];
  assert.equal(guidanceSavings(partial, formula).numericMet, null);
  assert.equal(guidanceSavings([...partial, pairs[3]], formula).numericMet, null);
  const impossible = guidanceSavings([...partial, pairs[4]], formula);
  assert.equal(impossible.generation.positiveLimit, 2);
  assert.equal(impossible.numericMet, false);
  assert.equal(guidanceSavings(pairs, formula).generation.met, false);
});

test('两侧正文净减少与实耗各自计算，缺证不按零，不能合计或任选一侧', () => {
  const pairs = ['generation', 'review'].flatMap((d) => savingsPairs(d, [5000, 5000, 5000, 5000]));
  assert.equal(guidanceSavings(pairs, formula).workVerified, false);
  for (const p of pairs) p.workVerified = true;
  assert.equal(guidanceSavings(pairs, formula).workVerified, true);
  assert.equal(guidanceSavings(pairs.slice(1), formula).workVerified, false);
  pairs[0].workVerified = false;
  assert.equal(guidanceSavings(pairs, formula).workVerified, false);
  assert.equal(guidanceSavings(pairs, formula).textReduced, true);
  assert.equal(guidanceSavings(pairs.slice(1), formula).textReduced, null);
  const { guidance } = pairs[0];
  guidance.candidate.net = null;
  assert.equal(guidanceSavings(pairs, formula).textReduced, null);
  guidance.candidate.net = -1;
  assert.equal(guidanceSavings(pairs, formula).textReduced, false);
  guidance.candidate.net = 650;
  guidance.stable.net = 0;
  assert.equal(guidanceSavings(pairs, formula).textReduced, false);
  guidance.shared = [];
  const result = guidanceSavings(pairs, formula);
  assert.equal(result.textReduced, null);
  assert.equal(result.numericMet, true);
});
