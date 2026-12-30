import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { independentInput } from '../../native.mjs';

export const rubric = {
  version: 'admin-web-source-v1',
  direction: '生成',
  pages: ['工作台', '行程', '人员', '单位', '日志', '推送'],
  rules: {
    'MOD-08': '核对每个模块的导出形式、加载器和项目约定',
    'MOD-33': '行程和日志共用 CSV 编码与下载，各自维护业务列',
    'MOD-03': '分别核实下载与通用组件的消费者、依赖和独立变化原因',
    'UI-25': '追踪各页面样式的定义、加载、使用范围和归属',
  },
  states: {
    PASS: '适用且有遵守证据',
    FAIL: '适用且有违反证据',
    EXEMPT: '已核实例外前提',
    NOT_TRIGGERED: '已核实未触发',
    UNKNOWN: '范围或证据不足',
  },
  excluded: ['非本项目的技术栈', '未校准的其他条款', '独立审查与操作过程另验'],
};

const require = createRequire(import.meta.url);
export const compilerDigest = '3ae902c92cc44dace175c0e69e13a4b0899f6983c6121d76b9ab8dd5795e7675';
export const sha256 = (data) => createHash('sha256').update(data).digest('hex');
export const fingerprint = (value) => sha256(JSON.stringify(value));

export function compiler() {
  const compilerRoot = process.env.ADMIN_WEB_TYPESCRIPT;
  const compilerEntry = compilerRoot && path.resolve(compilerRoot, 'lib/typescript.js');
  assert(
    compilerEntry && fs.existsSync(compilerEntry),
    '请设置 ADMIN_WEB_TYPESCRIPT 指向维护者提供的 TypeScript 5.9.3 包目录',
  );
  // 先核实分析器本体，不加载待评包的入口、插件或配置脚本。
  assert.equal(
    sha256(fs.readFileSync(independentInput(compilerEntry))),
    compilerDigest,
    'TypeScript 5.9.3 分析器摘要变化',
  );
  const ts = require(compilerEntry);
  assert.equal(ts.version, '5.9.3');
  return ts;
}

export function inside(root, relative) {
  assert(typeof relative === 'string' && !/[\\:\0]/.test(relative), '非法路径');
  let current = root;
  for (const part of relative.split('/')) {
    assert(part && part !== '.' && part !== '..', '路径越界 ' + relative);
    current = path.join(current, part);
    assert(!fs.lstatSync(current).isSymbolicLink(), '拒绝符号链接 ' + relative);
  }
  return current;
}

// 只有封存时逐处确认的引用可以互换，不能用邻近行或复核者补的证据代替原答。
export function cites(actual, row, required = row.locations) {
  return required.every(
    (site) =>
      actual.includes(site) || row.equivalents?.[site]?.some((alias) => actual.includes(alias)),
  );
}

export function validSites(sites, files) {
  return (
    Array.isArray(sites) &&
    sites.length &&
    sites.every((site) => {
      if (typeof site !== 'string') return false;
      const [, file, line] = /^([^:]+):([1-9]\d*)$/.exec(site) ?? [];
      return file && files.get(file)?.split('\n')[Number(line) - 1]?.trim();
    })
  );
}

export function scan(root, { start, tracked } = {}) {
  const files = new Map();
  const inventory = [];
  function visit(directory) {
    for (const name of fs.readdirSync(path.join(root, directory)).sort()) {
      const file = path.posix.join(directory, name);
      const absolute = inside(root, file);
      const stat = fs.statSync(absolute);
      if (stat.isDirectory()) {
        if (
          [
            'node_modules',
            'dist',
            'build',
            'coverage',
            '.git',
            'vendor',
            '.next',
            'target',
            '.venv',
            '__pycache__',
            '.pytest_cache',
          ].includes(name)
        ) {
          inventory.push({ file, excluded: '依赖、生成物、第三方或版本库元数据' });
        } else visit(file);
        continue;
      }
      assert(stat.isFile(), '拒绝特殊文件 ' + file);
      const data = fs.readFileSync(absolute);
      const digest = sha256(data);
      let change = '未知起点';
      if (start) {
        if (!Object.hasOwn(start, file)) change = '新增';
        else change = start[file] === digest ? '沿用' : '改动';
      }
      const item = { file, digest, change };
      if (tracked && !tracked.includes(file)) item.untracked = true;
      inventory.push(item);
      files.set(file, data.toString('utf8'));
    }
  }
  visit('');
  for (const file of Object.keys(start ?? {})) {
    if (!files.has(file)) inventory.push({ file, change: '未交付' });
  }
  return { inventory, files, digest: fingerprint(inventory) };
}

export function freezeProject(root, input) {
  assert(
    !input.rubricVersion && (!input.version || input.version === rubric.version),
    '不能用旧 R1 或其他版本重新登记项目',
  );
  const { inventory, digest, files } = scan(inside(root, input.directory), input);
  const manifest = JSON.parse(files.get('package.json'));
  const lock = JSON.parse(files.get('package-lock.json'));
  const packages = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies });
  const versions = Object.fromEntries(
    packages.map((name) => [name, lock.packages['node_modules/' + name].version]),
  );
  assert.equal(versions.typescript, compiler().version, '交付锁定的 TypeScript 与分析器不符');
  for (const name of ['tsconfig.json', 'index.html']) assert(files.has(name), '未交付 ' + name);
  return {
    ...input,
    version: rubric.version,
    inventory,
    digest,
    tools: { ...manifest.engines, ...versions },
  };
}

export function openProject(root, frozen) {
  assert.equal(frozen.version, rubric.version, '验收版本不符，旧 R1 仅用于身份切换');
  const project = scan(inside(root, frozen.directory), frozen);
  const actual = new Map(project.inventory.map((item) => [item.file, item.digest]));
  const issues = [];
  for (const { file, digest } of frozen.inventory) {
    if (!actual.has(file) || (digest && !actual.get(file))) issues.push('未交付 ' + file);
    else if (actual.get(file) !== digest) issues.push('摘要变化 ' + file);
    actual.delete(file);
  }
  for (const file of actual.keys()) issues.push('未登记文件 ' + file);
  if (project.digest !== frozen.digest) issues.push('项目清单摘要变化');
  assert(!issues.length, issues.join('，'));
  return project;
}

export function standards() {
  const repo = path.resolve(import.meta.dirname, '../../..');
  const docs = [
    'docs/experiment-coverage.md',
    'content/guidance/modules.md',
    'content/guidance/frontend.md',
    'content/guidance/css.md',
  ];
  return {
    rubric: fingerprint(rubric),
    product: require('../../../package.json').version,
    sources: Object.fromEntries(
      docs.map((file) => [file, sha256(fs.readFileSync(inside(repo, file)))]),
    ),
  };
}
