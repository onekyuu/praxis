import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { compiler, compilerDigest, fingerprint, inside, sha256 } from './snapshot.mjs';

const experiments = path.resolve(import.meta.dirname, '../..');
const require = createRequire(import.meta.url);

// 完整项目单独绑定这两个评分实现，其余入口仍按全部脚本核对。
export const projectScorers = ['generation-score.mjs', 'review-score.mjs'];

export function analyzer({ scripts: useScripts = true, project = false } = {}) {
  assert.equal(require('prettier/package.json').version, '3.9.10', '解析器与锁定版不符');
  const files = fs
    .readdirSync(import.meta.dirname)
    .filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs'))
    .sort();
  files.push(
    'service_index.py',
    'rust-index/Cargo.toml',
    'rust-index/Cargo.lock',
    'rust-index/main.rs',
    '../../tasks/review/match.mjs',
    '../../projects/coverage.mjs',
    '../../projects/generation.mjs',
    '../../projects/review-evidence.mjs',
  );
  const scripts = files.map((file) => [
    file,
    sha256(fs.readFileSync(path.join(import.meta.dirname, file))),
  ]);
  const parser = (name) =>
    sha256(fs.readFileSync(new URL(import.meta.resolve('prettier/plugins/' + name))));
  return {
    node: process.version,
    ...(useScripts && { typescript: compiler().version, compiler: compilerDigest }),
    prettier: require('prettier/package.json').version,
    css: parser('postcss'),
    html: parser('html'),
    code: fingerprint(
      project ? scripts.filter(([file]) => !projectScorers.includes(file)) : scripts,
    ),
  };
}

function batchName(name) {
  assert(
    typeof name === 'string' && /^(?:[a-z0-9][a-z0-9-]*\/)?\d{4}-\d{2}-\d{2}-\d{3}$/.test(name),
    '批次须用 YYYY-MM-DD-NNN 或 项目/YYYY-MM-DD-NNN',
  );
  return name.includes('/') ? name : 'admin-web/' + name;
}

// 报告固定在 runs/<项目>/<批次>/，从 runs 根定位同项目或跨项目的原件。
export function batchLink(name, file) {
  return '../../' + batchName(name) + '/' + file;
}

export function readBatch(name) {
  return inside(experiments, 'runs/' + batchName(name));
}

export function readSeal(directory, name) {
  const data = fs.readFileSync(inside(directory, name + '.json'));
  const digest = fs.readFileSync(inside(directory, name + '.sha256'), 'utf8').trim();
  assert.equal(sha256(data), digest, name + ' 封存摘要变化');
  return JSON.parse(data);
}

export function batchJSON(value) {
  return JSON.stringify(value, null, 2) + '\n';
}

export function saveBatch(name, results, report, materials = {}) {
  const [project, target] = batchName(name).split('/');
  let parent = experiments;
  for (const folder of ['runs', project]) {
    if (!fs.existsSync(path.join(parent, folder))) fs.mkdirSync(path.join(parent, folder));
    parent = inside(parent, folder);
  }
  const dir = path.join(parent, target);
  fs.mkdirSync(dir, { mode: 0o700 });
  for (const [key, value] of Object.entries({ results, ...materials })) {
    assert(/^[a-z0-9-]+$/.test(key), '无效材料编号');
    const data = batchJSON(value);
    fs.writeFileSync(path.join(dir, key + '.json'), data, { flag: 'wx' });
    if (key === 'authorization' || key === 'verification')
      fs.writeFileSync(path.join(dir, key + '.sha256'), sha256(data) + '\n', { flag: 'wx' });
  }
  fs.writeFileSync(path.join(dir, 'report.md'), report, { flag: 'wx' });
  console.log(path.join(dir, 'report.md'));
}
