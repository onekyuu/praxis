import assert from 'node:assert/strict';
import test from 'node:test';
import { fingerprint } from '../evaluators/source/snapshot.mjs';
import { capabilities, coveredRules } from './capabilities.mjs';
import { replayCase } from './calibration.mjs';

function sample(rule, expected, actual = expected) {
  const rounds = ['one', 'two'].map((session) => ({
    session,
    complete: true,
    conformance: actual,
    basis: actual === 'PASS' ? 'DIRECT' : 'NONE',
  }));
  return { rule, expected, rounds };
}

test('同一维度至少有一组同条款正反对照，只复用已观察且无分歧的条款', () => {
  const rows = [sample('MOD-20', 'FAIL'), sample('MOD-33', 'PASS')];
  assert.equal(coveredRules(capabilities(rows)).size, 0);
  rows.push(sample('MOD-20', 'PASS'), sample('MOD-03', 'FAIL', 'PASS'), sample('UI-25', 'PASS'));
  const groups = capabilities(rows);
  assert.deepEqual([...coveredRules(groups)], ['MOD-20', 'MOD-33']);
  const files = groups.find((g) => g.name === '文件与模块');
  assert.deepEqual(files.paired, ['MOD-20']);
  assert.deepEqual(files.sides, { 'MOD-20': ['FAIL', 'PASS'], 'MOD-33': ['PASS'] });
  assert.deepEqual(files.unresolved, ['MOD-03']);
  rows[2].rounds[0].complete = false;
  assert.equal(coveredRules(capabilities(rows)).size, 0);
  rows[2].rounds[1].session = 'one';
  assert.throws(() => capabilities(rows), /换序/);
});

test('两轮确认同一历史事实时可单独复判时点依据，原答、未决和反例不被改写', () => {
  const locations = ['record.ts:2', 'screen.ts:5'];
  const rounds = ['a', 'b'].map((name) => ({
    name,
    status: 'PASS',
    reason: '写入成交价',
    exception: '现价另取',
    full: true,
    citations: locations,
  }));
  const row = { rule: 'MOD-23', expected: 'EXEMPT', rounds };
  const resolution = {
    rounds: fingerprint(rounds),
    locations,
    asOf: '下单',
    current: '现在',
    conformance: 'PASS',
    basis: 'SNAPSHOT',
    reason: '旧单须保留成交价',
  };
  const replay = (fix) => replayCase(row, fix).map((r, i) => ({ ...r, session: rounds[i].name }));
  const negative = sample(row.rule, 'FAIL');
  const check = (fix) => coveredRules(capabilities([negative, { ...row, rounds: replay(fix) }]));
  assert(!check().has(row.rule));
  assert(check(resolution).has(row.rule));
  assert.equal(replay(resolution)[0].original, 'PASS');
  assert.equal(replay()[0].basis, 'DIRECT');
  assert.throws(() => replay({ ...resolution, locations: ['record.ts:2', 'screen.ts:6'] }), /原判/);
  assert.throws(() => replay({ ...resolution, current: '下单' }), /时点/);
  assert.throws(() => replayCase({ ...row, rule: 'MOD-20' }, resolution), /套用/);
  for (const status of ['FAIL', 'UNKNOWN']) {
    rounds[0].status = status;
    assert.throws(() => replay(resolution), /原答/);
    assert.throws(() => replay({ ...resolution, rounds: fingerprint(rounds) }), /原判/);
  }
});
