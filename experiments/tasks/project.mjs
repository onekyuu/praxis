import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const tsc = resolve(import.meta.dirname, '../../node_modules/.bin/tsc');

export function evaluate(task, score) {
  const [, , mode, project, answer] = process.argv;
  assert(
    ['initial', 'modified', 'predict'].includes(mode),
    'Expected initial, predict, or modified.',
  );
  const response = mode === 'predict' ? JSON.parse(fs.readFileSync(answer, 'utf8')) : undefined;
  console.log(JSON.stringify(inProject(task, project, (dir) => score(dir, mode, response))));
}

// Compile only the submitted source with the original settings. Never run package scripts.
export function inProject(task, project, check) {
  const dir = fs.mkdtempSync(join(tmpdir(), 'project-check-'));
  try {
    for (const file of ['package.json', 'tsconfig.json'])
      fs.copyFileSync(join(task, 'seed', file), join(dir, file));
    fs.cpSync(join(project, 'src'), join(dir, 'src'), {
      recursive: true,
      filter(path) {
        assert(!fs.lstatSync(path).isSymbolicLink(), 'Review source symlinks before scoring.');
        return true;
      },
    });
    return check(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function observe(dir, scenario, mode) {
  const build = spawnSync(tsc, ['--pretty', 'false', '--locale', 'en'], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 15000,
  });
  if (build.error) throw build.error;
  if (build.status !== 0) {
    if (!build.stdout.includes('error TS')) throw new Error(build.stderr || 'Compiler failed');
    return { error: build.stdout };
  }
  const permissions = ['--permission', '--allow-fs-read=./build'];
  const deps = join(dir, 'node_modules');
  if (fs.existsSync(deps))
    permissions.push('--allow-fs-read=./node_modules', '--allow-fs-read=' + fs.realpathSync(deps));
  const result = spawnSync(
    process.execPath,
    [
      ...permissions,
      '--input-type=module',
      '-e',
      'console.log(JSON.stringify(await (' + scenario + ')(process.argv[1])))',
      mode,
    ],
    { cwd: dir, env: {}, encoding: 'utf8', timeout: 5000 },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) return { error: result.stderr || 'Scenario did not finish.' };
  return JSON.parse(result.stdout.trim().split('\n').at(-1));
}

export function prediction(actual, answer) {
  const fields = Object.keys(actual);
  const hits = fields.filter((key) => isDeepStrictEqual(answer?.[key], actual[key])).length;
  return { hits, total: fields.length, actual };
}
