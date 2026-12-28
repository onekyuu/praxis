import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fingerprint, inside, scan, sha256 } from './snapshot.mjs';
import { readSeal } from './batch.mjs';
import { assemble, frozenMaterials, projects } from '../../projects/inputs.mjs';
import { scoringCriteria } from '../../projects/calibration.mjs';
import { evidenceVersion, reviewRoots } from '../../projects/review-evidence.mjs';

test('干净检出可离线走通三个入口，报告可回查，复算不覆盖输入或已有批次', (t) => {
  const experiments = join(import.meta.dirname, '../..');
  fs.mkdirSync(join(experiments, 'runs'), { recursive: true });
  const project = 'smoke-' + randomUUID();
  const root = join(inside(experiments, 'runs'), project);
  fs.mkdirSync(root, { mode: 0o700 });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const batch = (n) => project + '/2026-01-01-' + String(n).padStart(3, '0');
  const dir = (n) => join(experiments, 'runs', batch(n));
  function seal(n, key, value) {
    const text = JSON.stringify(value);
    fs.writeFileSync(join(dir(n), key + '.json'), text);
    fs.writeFileSync(join(dir(n), key + '.sha256'), sha256(text));
  }
  function run(name, ...ids) {
    return spawnSync(
      process.execPath,
      [join(import.meta.dirname, name + '.mjs'), ...ids.map(batch)],
      { encoding: 'utf8' },
    );
  }
  function result(name, ...ids) {
    const cmd = run(name, ...ids);
    assert.equal(cmd.status, 0, cmd.stderr);
    const folder = dir(ids.at(-1));
    const text = fs.readFileSync(join(folder, 'results.json'), 'utf8');
    const report = fs.readFileSync(join(folder, 'report.md'), 'utf8');
    for (const [, link] of report.matchAll(/\]\(([^)]+)\)/g))
      assert(fs.existsSync(join(folder, link)), link);
    return { json: JSON.parse(text), report, digest: sha256(text) };
  }

  const control = result('calibrate', 1);
  assert(control.json.program.passed);
  assert(!control.json.semantic.passed);
  assert.match(control.report, /无独立封存意见/);
  const source = join(dir(2), 'source');
  fs.mkdirSync(source, { recursive: true });
  fs.writeFileSync(
    join(source, 'plugin.ts'),
    'export default function load(){}\nthrow Error("禁止执行")',
  );
  const roots = [
    {
      root: 'entry',
      rule: 'MOD-08',
      responsibility: '插件入口',
      variant: 'exempt',
      cause: '默认导出',
      applicability: '既有加载协议',
      impact: '命名导出会破坏加载',
      counterevidence: '普通模块约定不适用',
      locations: ['plugin.ts:1'],
    },
  ];
  seal(2, 'frozen', {
    version: 'project-review-v1',
    project: '合成检查',
    synthetic: true,
    target: scan(source).digest,
    comparison: '完整树',
    roots: fingerprint(roots),
  });
  seal(2, 'roots', roots);
  seal(2, 'answer', []);
  const original = scan(dir(2)).digest;
  const first = result('evaluate', 2, 3);
  assert.equal(first.json.review.rows[0].status, 'CLEAR');
  assert.match(first.report, /MOD-08.*CLEAR.*plugin.ts:1/);
  assert.equal(result('evaluate', 2, 4).digest, first.digest);
  assert.equal(run('evaluate', 2, 3).status, 2);
  assert.equal(sha256(fs.readFileSync(join(dir(3), 'results.json'))), first.digest);
  assert.equal(scan(dir(2)).digest, original);

  fs.mkdirSync(dir(5));
  seal(5, 'comparison', {
    version: 'source-comparison-v1',
    baseline: [{ batch: batch(3), sha256: first.digest }],
  });
  const comparison = result('compare', 5, 6);
  assert.equal(comparison.json.baseline.totals[0].exceptionFalsePositive.value, 0);
  assert.match(comparison.report, /MOD-08.*0\/1（0.0%）/);
  assert.match(comparison.report, /仅有基线/);
  fs.appendFileSync(join(dir(3), 'results.json'), ' ');
  assert.equal(run('compare', 5, 7).status, 2);
  assert(!fs.existsSync(dir(7)));

  const targetDir = join(dir(8), 'source');
  fs.mkdirSync(targetDir, { recursive: true });
  fs.writeFileSync(
    join(targetDir, 'booking.ts'),
    'if (saved) {\n  if (saved.sku !== sku) throw Error();\n  return saved;\n}\n',
  );
  const conflict = {
    root: 'repeat',
    rule: 'SVC-08',
    responsibility: '已有单号改变数量',
    variant: 'fail',
    cause: '未比较数量',
    applicability: '同商品不同数量',
    impact: '错误返回原订单',
    counterevidence: '换商品会拒绝',
    locations: ['booking.ts:2', 'booking.ts:3'],
    anchors: ['booking.ts:2'],
    equivalents: { 'booking.ts:2': ['booking.ts:1'] },
  };
  const target = scan(targetDir).digest;
  const answer = [{ reason: '同一商品改数量后仍返回原单', locations: ['booking.ts:1'] }];
  const input = { target, comparison: '整树', roots: [conflict], answer };
  seal(8, 'frozen', {
    version: 'project-review-v2',
    project: '合成检查',
    synthetic: true,
    target,
    comparison: input.comparison,
    roots: fingerprint(input.roots),
  });
  seal(8, 'roots', input.roots);
  seal(8, 'answer', answer);
  seal(8, 'checks', [
    {
      source: '独立只读',
      session: 'synthetic',
      digest: fingerprint(input),
      judgments: [{ ...conflict, finding: 0, verdict: 'match' }],
    },
  ]);
  const located = result('evaluate', 8, 9);
  assert(!fs.existsSync(join(dir(9), 'verification.json')));
  assert.match(located.report, /LOCATED.*booking.ts:1/);
  fs.mkdirSync(dir(10));
  seal(10, 'comparison', {
    version: 'source-comparison-v1',
    baseline: [{ batch: batch(9), sha256: located.digest }],
  });
  const [metric] = result('compare', 10, 11).json.baseline.totals;
  assert.equal(metric.rootDetection.value, 1);
  assert.equal(metric.location.value, 1);
  assert.equal(metric.completeEvidence.value, 0);
  assert.equal(metric.paired.value, null);

  // 固定整树只用于验证跨栈取证及缺答分母，不能算作生成交付成绩。
  const baseline = [];
  let count = 0;
  for (const [i, project] of projects.entries()) {
    const n = 12 + 2 * i;
    const source = join(dir(n), 'source');
    fs.mkdirSync(source, { recursive: true });
    assemble({ project, direction: 'review' }, source);
    const frozen = {
      version: 'project-generation-v1',
      project,
      synthetic: true,
      author: 'synthetic-author',
      target: scan(source).digest,
      input: fingerprint(frozenMaterials(project).frozen),
      criteria: scoringCriteria(null),
      conditions: { evidenceVersion },
    };
    seal(n, 'frozen', frozen);
    const { json, report, digest } = result('evaluate', n, n + 1);
    const packet = readSeal(dir(n + 1), 'verification');
    assert.deepEqual(packet.files, Object.fromEntries(frozenMaterials(project).review));
    assert(!('answer' in packet));
    assert.match(report, /源码生成/);
    assert.match(report, /缺少预期位置/);
    assert(json.generation.rows.every((r) => r.status === 'UNKNOWN' && r.missing));
    count += json.generation.rows.length;
    baseline.push({ batch: batch(n + 1), sha256: digest });
  }
  assert.equal(count, 76);
  fs.mkdirSync(dir(20));
  seal(20, 'comparison', { version: 'source-comparison-v1', baseline });
  assert.equal(
    result('compare', 20, 21).json.baseline.totals.reduce((n, r) => n + r.missing, 0),
    76,
  );

  const files = join(dir(22), 'source');
  fs.mkdirSync(files, { recursive: true });
  const api = 'business-api';
  const { tree } = assemble({ project: api, direction: 'review' }, files);
  const references = reviewRoots(api);
  const claim = [{ reason: '锁中 Python 版本约束可能影响安装', locations: ['uv.lock:3'] }];
  const request = { target: tree, comparison: '整树', roots: references, answer: claim };
  seal(22, 'frozen', {
    version: 'project-review-v2',
    project: api,
    target: tree,
    comparison: request.comparison,
    roots: fingerprint(references),
    conditions: { evidenceVersion },
  });
  seal(22, 'roots', references);
  seal(22, 'answer', claim);
  const { packetDigest } = result('evaluate', 22, 23).json;
  const packet = readSeal(dir(23), 'verification');
  assert.equal(sha256(fs.readFileSync(join(dir(23), 'verification.json'))), packetDigest);
  assert.deepEqual(packet.answer, claim);
  assert.equal(packet.files['uv.lock'], fs.readFileSync(join(files, 'uv.lock'), 'utf8'));
  assert(packet.tasks.every((r) => !('variant' in r || 'root' in r || 'cause' in r)));
  const check = {
    session: 'reviewer',
    source: '独立只读',
    digest: fingerprint(request),
    judgments: [
      {
        finding: 0,
        verdict: 'unrelated',
        root: '-',
        locations: claim[0].locations,
        cause: '解释器版本不属于预设的业务责任',
        applicability: '锁校验',
        impact: '影响安装',
        counterevidence: '不同写法可能兼容',
      },
    ],
  };
  delete packet.files['uv.lock'];
  const omitted = sha256(JSON.stringify(packet, null, 2) + '\n');
  for (const receipt of [undefined, omitted]) {
    seal(22, 'checks', [{ ...check, packetDigest: receipt }]);
    assert.match(run('evaluate', 22, 24).stderr, /实收材料摘要/);
    assert(!fs.existsSync(dir(24)));
  }
  seal(22, 'checks', [{ ...check, packetDigest }]);
  assert.deepEqual(result('evaluate', 22, 24).json.review.disputes, []);
});
