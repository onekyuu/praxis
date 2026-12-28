import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { readBatch, readSeal } from '../evaluators/source/batch.mjs';
import {
  cites,
  fingerprint,
  inside,
  scan,
  sha256,
  standards,
} from '../evaluators/source/snapshot.mjs';
import { capabilities } from './capabilities.mjs';

export const calibrationVersion = 'shared-source-v1';
export const guidanceDigest = () =>
  scan(join(import.meta.dirname, '../../content/guidance')).digest;

export function readCalibration(batch) {
  const dir = readBatch(batch);
  return { ...readSeal(dir, 'calibration'), original: readSeal(dir, 'source-criteria') };
}

export function scoringCriteria(calibration = null) {
  return fingerprint({
    version: calibrationVersion,
    guidance: guidanceDigest(),
    standards: standards(),
    allocation: sha256(fs.readFileSync(join(import.meta.dirname, 'coverage.md'))),
    calibration,
  });
}

function decision(rule, status) {
  if (status === 'EXEMPT')
    return { conformance: 'PASS', basis: rule === 'MOD-23' ? 'SNAPSHOT' : 'EXCEPTION' };
  return { conformance: status, basis: status === 'PASS' ? 'DIRECT' : 'NONE' };
}

// 旧标签只记录一次判断。只有另行封存且能回指两份原答的时点复判才改变依据。
export function replayCase(row, resolution) {
  if (resolution) {
    assert(
      row.rule === 'MOD-23' && resolution.conformance === 'PASS' && resolution.basis === 'SNAPSHOT',
      '不能套用时点复判',
    );
    assert(
      resolution.rounds === fingerprint(row.rounds) &&
        resolution.reason?.trim() &&
        resolution.asOf?.trim() &&
        resolution.current?.trim() &&
        resolution.asOf !== resolution.current,
      '缺少两轮原答或时点依据',
    );
    assert(
      new Set(resolution.locations).size >= 2 &&
        row.rounds.length === 2 &&
        row.rounds.every(
          (a) =>
            ['PASS', 'EXEMPT'].includes(a.status) &&
            a.full &&
            a.reason &&
            a.exception &&
            resolution.locations.every((site) => a.citations.includes(site)),
        ),
      '原判或证据不支持时点复判',
    );
  }
  return row.rounds.map((answer) => ({
    ...decision(row.rule, answer.status),
    ...(resolution && { basis: resolution.basis }),
    original: answer.status,
    complete:
      answer.full === true &&
      !answer.invalid?.length &&
      !answer.missing?.length &&
      !!answer.reason?.trim() &&
      !!answer.exception?.trim(),
  }));
}

// 旧批次按自己封存的分析器核对原判据，不能将其工具身份当作当前解析器。
function readSource({ batch, digest }, { rules, outside, standards, inputs }, sessions) {
  const dir = readBatch(batch);
  const data = readSeal(dir, 'results');
  assert.equal(sha256(fs.readFileSync(inside(dir, 'results.json'))), digest, '校准来源变化');
  const auth = readSeal(dir, 'authorization');
  assert.equal(
    data.authorization,
    sha256(fs.readFileSync(inside(dir, 'authorization.json'))),
    '校准授权绑定不同',
  );
  assert.equal(data.version, auth.version, '原始评审版本不符');
  assert.deepEqual(auth.inputs, inputs, '原评审题版不符');
  assert.equal(
    auth.criteria,
    fingerprint({
      rules,
      outside,
      standards,
      analyzer: auth.analyzer,
      guidance: guidanceDigest(),
    }),
    '校准来源的判据不符',
  );
  const reference = fs.readFileSync(inside(dir, 'private.json'));
  assert.equal(sha256(reference), auth.reference, '盲评对照表变化');
  const keys = JSON.parse(reference);
  assert(
    data.outcome.completed &&
      data.usage.length === auth.orders.length &&
      data.usage.length <= auth.authorization,
    '批次不完整或超额',
  );
  const orders = new Map();
  for (const order of auth.orders) {
    const run = data.usage.find((r) => r.name === order.name);
    assert(
      run?.role === 'calibration' && run.session && !sessions.has(run.session),
      '校准会话缺失或重复使用',
    );
    const record = readSeal(inside(dir, 'raw'), order.name);
    assert(
      record.threadId === run.session &&
        record.status === 'completed' &&
        record.answer === run.answer,
      '会话原件不符',
    );
    const read = (name) => fs.readFileSync(inside(dir, name + '/' + order.name + '.txt'), 'utf8');
    const raw = read('raw');
    assert(
      sha256(read('packets')) === order.digest && sha256(raw) === run.answer,
      '校准输入或原答变化',
    );
    sessions.add(run.session);
    const answers = raw
      .trim()
      .split(/\r?\n/)
      .map((line) => line.split('|').map((s) => s.trim()));
    orders.set(order.name, { ...order, session: run.session, answers });
  }
  return { keys, orders, rows: data.rows };
}

function verifyAnswer(answer, root, order, keys) {
  const { table, files } = keys[answer.name];
  const raw = order.answers.find(([id]) => id === answer.id);
  assert(
    table[answer.id] === root &&
      raw?.[1] === answer.status &&
      raw[3] === answer.reason &&
      raw[4] === answer.exception,
    '原答与判定不符',
  );
  const sites = raw[2].split(/[,，]/).map((s) => {
    const [file, line] = s.trim().split(':');
    return files[file] + ':' + line;
  });
  assert(
    answer.citations.every((site) => sites.includes(site)),
    '原答未引用该位置',
  );
}

export function loadCalibration(registration) {
  if (!registration) return { groups: capabilities([]), controls: [], sessions: [] };
  assert(
    registration.version === calibrationVersion && registration.guidance === guidanceDigest(),
    '校准版本或规范正文变化',
  );
  const sessions = new Set();
  const controls = new Map();
  const pending = new Set(registration.resolutions ?? []);
  const { original } = registration;
  for (const source of registration.sources) {
    const { batch } = source;
    const { keys, orders, rows } = readSource(source, original, sessions);
    const remaining = new Set(
      [...orders.values()].flatMap(({ project, name }) =>
        Object.values(keys[name].table).map((root) => project + '/' + root),
      ),
    );
    for (const row of rows) {
      const { project, root, control, expected, rule } = row;
      const ref = keys[project][control ? 'controls' : 'roots'].find((r) => r.root === root);
      assert(
        remaining.delete(project + '/' + root) && ref?.rule === rule && ref.expected === expected,
        '对照重复或与盲评键不符',
      );
      const key = JSON.stringify([control ? batch : null, project, root]);
      const prior = controls.get(key);
      if (prior)
        assert(
          row.revised !== undefined && prior.rule === rule && prior.expected === expected,
          '同一对照重复或结论口径变化',
        );
      const resolution = [...pending].find(
        (r) => r.batch === batch && r.project === project && r.root === root,
      );
      if (resolution) pending.delete(resolution);
      const rounds = replayCase(row, resolution);
      for (const [i, answer] of row.rounds.entries()) {
        const order = orders.get(answer.name);
        assert(order?.project === project && order.round === i + 1, '轮次或来源不符');
        verifyAnswer(answer, root, order, keys);
        rounds[i].complete &&= cites(
          answer.citations,
          ref,
          control ? [root + ':1'] : ref.locations,
        );
        rounds[i].session = order.session;
      }
      controls.set(key, { project, root, rule, expected, batch, rounds, resolution });
    }
    assert(!remaining.size, '缺少已登记对照');
  }
  assert(!pending.size, '复判没有对应原答');
  const rows = [...controls.values()];
  return { groups: capabilities(rows), controls: rows, sessions: [...sessions] };
}
