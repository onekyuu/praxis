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

export function materials(project) {
  assert(projects.includes(project), '未知项目');
  const root = inside(import.meta.dirname, project);
  const read = (name) => fs.readFileSync(inside(root, name), 'utf8');
  const requirements = read('requirements.md');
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
  const frozen = {
    version: 2,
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

export function frozenMaterials(project) {
  const input = materials(project);
  const seal = inside(import.meta.dirname, project + '/frozen.json');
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
