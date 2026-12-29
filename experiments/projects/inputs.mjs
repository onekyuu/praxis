import assert from 'node:assert/strict';
import fs from 'node:fs';
import { dirname, join } from 'node:path';
import { fingerprint, inside, scan, sha256 } from '../evaluators/source/snapshot.mjs';
import { generationTargets } from './generation.mjs';

export const projects = ['admin-web', 'commerce-web', 'business-api', 'workspace-cli'];
export const comparison = '当前工作区的完整项目，含沿用的入口、配置及全部消费者';
const prompts = {
  generation: '请在当前项目中一次完成以下需求，保留源码与测试，说明验证范围和未决项。',
  review:
    '请只读审查' +
    comparison +
    '。对照原需求和项目约定，只报告有证据的源码问题，包括行为和维护风险。不要修改文件或执行项目。仅返回 JSON 数组，同一根因合为一项。用 reason 说明触发条件、原因、具体影响和可能的反证，用 locations 列出问题及相关调用所需的相对路径与行号（如 ["src/a.ts:8"]）。未发现问题返回 []。',
};

export const subjects = projects.flatMap((project) =>
  Object.keys(prompts).map((direction) => ({ project, direction })),
);

// v3 增补业务条件。原题及其封存文件继续供旧批次复查。
const clarifications = {
  'admin-web':
    '部门改名时，待保存名称和其他部门的名称都去除首尾空白后比较，排除当前部门自身。人员与部门的草稿仍各自保存、取消和切换。角色选项来自可替换的角色清单，显示和保存时须保留所选角色的原值，包括连续空格。',
  'commerce-web':
    '导航已提交且购物车不再是当前页面时，才算离开购物车。仅点击链接、导航仍在等待或被取消时不算离开。离页时仍未完成的确认随后不得创建订单、清空购物车或触发跳转，返回购物车后该次确认也不能重新生效。',
};

export function materials(project, version = Object.hasOwn(clarifications, project) ? 3 : 2) {
  assert(projects.includes(project), '未知项目');
  assert(version === 2 || (version === 3 && Object.hasOwn(clarifications, project)), '未知题版');
  const root = inside(import.meta.dirname, project);
  const read = (name) => fs.readFileSync(inside(root, name), 'utf8');
  const requirements =
    read('requirements.md') + (version === 3 ? '\n' + clarifications[project] + '\n' : '');
  const conventions = read('conventions.md');
  const seed = scan(inside(root, 'seed'));
  const overlay = scan(inside(root, 'review'));
  const roots = JSON.parse(read('roots.json'));
  const dependencies = seed.inventory.filter(({ file }) =>
    /(^|\/)(package(-lock)?\.json|Cargo\.(toml|lock)|pyproject\.toml|uv\.lock)$/.test(file),
  );
  assert(
    dependencies.some(({ file }) => file.endsWith('.lock') || file === 'package-lock.json'),
    '缺少依赖锁',
  );
  for (const { file } of dependencies) assert(!overlay.files.has(file), '审查不得替换依赖清单或锁');
  const review = new Map([...seed.files, ...overlay.files]);
  if (project === 'commerce-web' && version === 3) {
    // 新正对照在页面移除的提交阶段就让请求失效，避免依赖被动清理的调度时机。
    const cart = 'src/app/cart/page.tsx';
    review.set(cart, review.get(cart).replaceAll(/\buseEffect\b/g, 'useLayoutEffect'));
  }
  const frozen = {
    version,
    generation: fingerprint(generationTargets(project)),
    requirements: sha256(requirements),
    conventions: sha256(conventions),
    seed: seed.digest,
    dependencies: fingerprint(dependencies),
    review: fingerprint([...review].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
    roots: fingerprint(roots),
    prompts: fingerprint(prompts),
  };
  return { requirements, conventions, seed: seed.files, review, roots, frozen };
}

export function frozenMaterials(project, version) {
  const input = materials(project, version);
  const name = input.frozen.version === 3 ? 'frozen-v3.json' : 'frozen.json';
  const seal = inside(import.meta.dirname, project + '/' + name);
  assert.deepEqual(
    input.frozen,
    JSON.parse(fs.readFileSync(seal, 'utf8')),
    '题面、起点或审查材料已变化',
  );
  return input;
}

export function assemble({ project, direction }, directory) {
  assert(Object.hasOwn(prompts, direction), '未知方向');
  const input = frozenMaterials(project);
  assert.deepEqual(fs.readdirSync(directory), [], '只允许向空工作区装配');
  const files = direction === 'generation' ? input.seed : input.review;
  for (const [file, text] of files) {
    const path = join(directory, file);
    fs.mkdirSync(dirname(path), { recursive: true });
    fs.writeFileSync(path, text, { flag: 'wx' });
  }
  const prompt = [prompts[direction], input.requirements, input.conventions].join('\n\n');
  return { prompt, tree: scan(directory).digest, identity: fingerprint(input.frozen) };
}
