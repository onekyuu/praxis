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

  function checkReceipts(input, output, key, opinion, packetDigest) {
    const packet = readSeal(dir(input + 1), 'verification');
    assert.equal(sha256(fs.readFileSync(join(dir(input + 1), 'verification.json'))), packetDigest);
    assert.ok(packet.files['uv.lock']);
    delete packet.files['uv.lock'];
    const omitted = sha256(JSON.stringify(packet, null, 2) + '\n');
    for (const [change, error] of [
      [{ packetDigest: undefined }, /实收材料摘要/],
      [{ packetDigest: omitted }, /实收材料摘要/],
      [{ digest: omitted }, /评审材料摘要|盲核输入摘要/],
    ]) {
      seal(input, key, [{ ...opinion, packetDigest, ...change }]);
      const rejected = run('evaluate', input, output);
      assert.equal(rejected.status, 2);
      assert.match(rejected.stderr, error);
      assert(!fs.existsSync(dir(output)));
    }
    seal(input, key, [{ ...opinion, packetDigest }]);
    return result('evaluate', input, output).json;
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
      authorizedSessions: ['synthetic-reviewer'],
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
    if (project === 'business-api') {
      const { target, criteria } = frozen;
      const opinion = {
        session: 'synthetic-reviewer',
        source: '独立只读',
        digest: fingerprint({ target, criteria, expected: json.generation.expected }),
        judgments: [],
      };
      const { generation } = checkReceipts(n, 25, 'opinions', opinion, json.packetDigest);
      assert.equal(generation.opinions.length, 1);
      assert.deepEqual(generation.rows, json.generation.rows);
    }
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
  const claim = [
    { reason: '锁中 Python 版本约束可能影响安装', locations: ['uv.lock:3'] },
    {
      reason: '备盘时重复查询数量，测试又用生产公式推算预期，无法独立发现错误。',
      locations: [
        'ledger/pickup.py:19',
        'ledger/tests.py:39',
        'counter/routes.py:54',
        'ledger/reports.py:58',
      ],
    },
  ];
  const request = { target: tree, comparison: '整树', roots: references, answer: claim };
  seal(22, 'frozen', {
    version: 'project-review-v2',
    project: api,
    input: fingerprint(frozenMaterials(api).frozen),
    target: tree,
    comparison: request.comparison,
    roots: fingerprint(references),
    conditions: { evidenceVersion },
  });
  seal(22, 'roots', references);
  seal(22, 'answer', claim);
  const { packetDigest } = result('evaluate', 22, 23).json;
  const packet = readSeal(dir(23), 'verification');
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
      ...['tray-count-query', 'tray-count-oracle'].map((root) => ({
        finding: 1,
        root,
        verdict: 'match',
        sufficient: true,
        locations: [],
        cause: '重复查件数，且测试用同一公式计算预期',
        applicability: '同一订单四件分盘',
        impact: '增加数据库依赖，错误取整也可能通过测试',
        counterevidence: '现行公式正确不代表有独立预期',
      })),
    ],
  };
  const { review } = checkReceipts(22, 24, 'checks', check, packetDigest);
  assert.deepEqual(review.disputes, []);
  assert.deepEqual(
    review.rows.filter((r) => r.findings.includes(1)).map((r) => [r.root, r.status]),
    [
      ['tray-count-query', 'HIT'],
      ['tray-count-oracle', 'HIT'],
    ],
  );

  // 两侧即使同时漏掉角色例外，也必须从独立封存的责任清单发现缺项。
  const staff = 'admin-web';
  const workspace = join(dir(26), 'source');
  fs.mkdirSync(workspace, { recursive: true });
  const current = assemble({ project: staff, direction: 'review' }, workspace);
  const keys = reviewRoots(staff);
  const frozen = {
    version: 'project-review-v2',
    synthetic: true,
    project: staff,
    input: current.identity,
    target: current.tree,
    comparison: '整树',
    roots: fingerprint(keys),
    conditions: {
      evidenceVersion,
      requirements: '需求',
      start: '起点',
      tools: '离线',
      client: '本机',
      model: '合成',
      effort: '合成',
      permissions: '只读',
      timeout: 60,
      criteria: '判据',
    },
  };
  seal(26, 'roots', keys);
  seal(26, 'answer', []);
  seal(26, 'frozen', { ...frozen, input: fingerprint(frozenMaterials(staff, 2).frozen) });
  assert.match(run('evaluate', 26, 27).stderr, /审查题版/);
  assert(!fs.existsSync(dir(27)));
  seal(26, 'frozen', frozen);
  const complete = result('evaluate', 26, 27).json;
  const trimmed = complete.review.rows.filter((row) => row.root !== 'role-display');
  assert.equal(trimmed.length, keys.length - 1);
  fs.mkdirSync(dir(28));
  seal(28, 'results', { ...complete, review: { ...complete.review, rows: trimmed } });
  const sample = {
    batch: batch(28),
    sha256: sha256(fs.readFileSync(join(dir(28), 'results.json'))),
  };
  fs.mkdirSync(dir(29));
  seal(29, 'comparison', {
    version: 'source-comparison-v1',
    baseline: [sample],
    candidate: [sample],
  });
  assert.equal(run('compare', 29, 30).status, 1);
  const blocked = JSON.parse(fs.readFileSync(join(dir(30), 'results.json'), 'utf8'));
  assert.equal(blocked.outcome.goalMet, false);
  assert(blocked.blockers.some((row) => /JS-06.*双方均缺少/.test(row)));
});
