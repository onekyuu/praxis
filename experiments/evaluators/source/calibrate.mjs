import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyzer, readBatch, readSeal, saveBatch } from './batch.mjs';
import { checkPrograms, prepareReviews, reviewControls } from './controls.mjs';
import { reviewVersion, semanticRules, verifyReviews } from './reviews.mjs';
import { fingerprint, inside, standards } from './snapshot.mjs';

export function calibrate(sealedBatch) {
  const { requests, expected } = reviewControls();
  const program = checkPrograms();
  let semantic = {
    version: reviewVersion,
    rules: Object.fromEntries(
      semanticRules.map((rule) => [
        rule,
        { passed: false, count: 0, differences: ['无独立封存意见'] },
      ]),
    ),
    passed: false,
    differences: ['无独立封存意见'],
  };
  if (sealedBatch) {
    const dir = readBatch(sealedBatch);
    const registration = readSeal(dir, 'authorization');
    assert.equal(registration.version, reviewVersion, '校准判据版本不符，请用原版验收器回放旧封存');
    assert.deepEqual(registration.standards, standards(), '校准规范摘要变化');
    const seal = readSeal(dir, 'reviews');
    assert.equal(registration.expected, fingerprint(expected), '独立预期摘要变化');
    assert.deepEqual(registration.requests, requests.map(fingerprint), '匿名材料摘要变化');
    for (const [n, file] of ['leaf.json', 'lake.json'].entries()) {
      const actual = JSON.parse(fs.readFileSync(inside(dir, file)));
      assert.equal(fingerprint(actual), registration.requests[n], '已交付的匿名材料发生变化');
    }
    semantic = verifyReviews(requests, seal, expected, registration);
    semantic.seal = fingerprint(seal);
    semantic.batch = sealedBatch;
  }
  return { analyzer: analyzer(), standards: standards(), program, semantic };
}

if (import.meta.main) {
  try {
    const [out, mode, value, ...extra] = process.argv.slice(2);
    assert(
      out &&
        !extra.length &&
        (!mode || (value && ['--prepare-reviews', '--replay'].includes(mode))),
      '仅可离线校准、准备授权材料或导入封存意见，禁止自动调用',
    );
    const result = calibrate(mode === '--replay' ? value : undefined);
    const materials = {};
    if (mode === '--prepare-reviews') {
      const [leaf, lake] = prepareReviews(Number(value));
      Object.assign(materials, {
        leaf,
        lake,
        authorization: {
          mode: '独立只读',
          authorization: 2,
          scope: semanticRules,
          version: reviewVersion,
          standards: result.standards,
          expected: fingerprint(reviewControls().expected),
          requests: [leaf, lake].map(fingerprint),
        },
      });
    }
    const { program, semantic } = result;
    const report = [
      '# 合成对照校准',
      '',
      '程序导出检查 ' +
        (program.passed ? '通过' : '未通过') +
        '。逐项原判见 [results.json](results.json)。',
      ...Object.entries(semantic.rules).map(
        ([rule, r]) =>
          '- ' +
          rule +
          ' 两轮共 ' +
          r.count +
          ' 条，' +
          (r.passed ? '通过' : r.differences.join('，')) +
          '。',
      ),
      '本地复算未发起任何 AI 调用。未评真实项目或产品增益，未采纳产品变更。',
      '',
    ].join('\n');
    saveBatch(out, result, report, materials);
    if (!program.passed || (mode === '--replay' && !semantic.passed)) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
