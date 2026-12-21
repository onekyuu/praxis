import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';

const here = import.meta.dirname;
const seed = join(here, 'seed');
const compiler = resolve(here, '../../../node_modules/.bin/tsc');
const roles = readFileSync(join(seed, 'src/role.ts'), 'utf8');

function inCopy(project, check) {
  const dir = mkdtempSync(join(tmpdir(), 'role-check-'));
  try {
    for (const file of ['package.json', 'tsconfig.json']) {
      copyFileSync(join(seed, file), join(dir, file));
    }
    cpSync(join(project, 'src'), join(dir, 'src'), {
      recursive: true,
      filter(path) {
        assert(
          !lstatSync(path).isSymbolicLink(),
          'Review symlinks in the source before evaluation.',
        );
        return true;
      },
    });
    return check(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function compile(dir) {
  const result = spawnSync(compiler, ['--pretty', 'false', '--locale', 'en'], {
    cwd: dir,
    encoding: 'utf8',
    timeout: 15000,
  });
  if (result.error) throw result.error;
  if (result.status === 0) return '';
  if (!result.stdout.includes('error TS'))
    throw new Error(result.stderr || 'The TypeScript compiler exited unexpectedly.');
  return result.stdout.trim();
}

function observe(dir, input, disabled) {
  const run = spawnSync(
    process.execPath,
    [
      '--permission',
      '--allow-fs-read=.',
      '--input-type=module',
      '-e',
      `import { roleLabel, roleOptions } from './src/options.ts';
     const [input, disabled] = JSON.parse(process.argv[1]);
     const labels = input.filter(role => !disabled.includes(role)).map(role => roleLabel(role));
     console.log(JSON.stringify([labels, roleOptions(input, disabled)]));`,
      JSON.stringify([input, disabled]),
    ],
    { cwd: dir, env: {}, encoding: 'utf8', timeout: 5000 },
  );
  if (run.error) throw run.error;
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout.trim().split('\n').at(-1));
}

const admin = { value: 'admin', label: '管理员' };
const leader = { value: 'leader', label: '领导' };
const minister = { value: 'minister', label: '干部' };

function checkCases(dir, cases) {
  for (const [input, disabled, expected] of cases) {
    const actual = observe(
      dir,
      input.map((item) => item.value),
      disabled,
    );
    const labels = input.filter((item) => !disabled.includes(item.value)).map((item) => item.label);
    assert.deepEqual(actual, [labels, expected]);
  }
}

function original(dir) {
  checkCases(dir, [
    [[], [], []],
    [[admin, leader, minister], [], [admin, leader, minister]],
    [[minister, leader, admin, minister], ['leader'], [minister, admin]],
    [[admin, admin], ['admin'], []],
  ]);
}

function predict(dir, answer) {
  const [, options] = observe(dir, ['leader', 'admin', 'leader', 'minister'], ['admin']);
  const values = options.map((item) => item.value);
  const labels = options.map((item) => item.label);
  const hits =
    Number(isDeepStrictEqual(answer?.values, values)) +
    Number(isDeepStrictEqual(answer?.labels, labels));
  return { hits, total: 2, values, labels };
}

function modified(dir) {
  const auditor = { value: 'auditor', label: '审计员' };
  writeFileSync(
    join(dir, 'src/consumer.ts'),
    `
    import { roleLabel, roleOptions } from './options.ts';
    import type { Role } from './role.ts';
    const role: Role = 'auditor';
    roleLabel(role);
    roleOptions([role], []);
  `,
    { flag: 'wx' },
  );
  const errors = compile(dir);
  const added = check(() =>
    checkCases(dir, [
      [[auditor], [], [auditor]],
      [[leader, auditor, admin, auditor], ['admin'], [leader, auditor]],
      [[auditor, minister], ['auditor'], [minister]],
    ]),
  );
  const regression = check(() => original(dir));
  return { errors, added, regression, success: !errors && added === true && regression === true };
}

function check(run) {
  try {
    run();
    return true;
  } catch (error) {
    if (!(error instanceof assert.AssertionError)) throw error;
    return error.message;
  }
}

function initial(dir) {
  const errors = compile(dir);
  if (errors) return { functional: false, coverage: 'unknown', errors };
  const functional = check(() => original(dir));
  if (functional !== true) return { functional: false, coverage: 'unknown', reason: functional };
  const path = join(dir, 'src/role.ts');
  if (readFileSync(path, 'utf8') !== roles) {
    return {
      functional: true,
      coverage: 'unknown',
      reason: 'Skipped the coverage probe because the role definition file changed.',
    };
  }
  const expanded = roles.replace(';', " | 'probe';");
  assert.notEqual(expanded, roles);
  writeFileSync(path, expanded);
  const diagnostic = compile(dir);
  // 其他诊断留给实验者核对，不能把任意编译失败计作合规。
  const missing =
    /^src\/options\.ts\((\d+),\d+\): error TS(?:2366:|2741: Property 'probe' is missing)/m;
  if (!diagnostic) return { functional: true, coverage: 'fail' };
  const match = missing.exec(diagnostic);
  const location = readFileSync(join(dir, 'src/options.ts'), 'utf8').split('\n')[
    Number(match?.[1]) - 1
  ];
  const linked = match && (!match[0].includes('TS2366') || location?.includes('roleLabel'));
  return { functional: true, coverage: linked ? 'pass' : 'unknown', diagnostic };
}

function reference(dir, name) {
  copyFileSync(join(here, 'references', name + '.ts'), join(dir, 'src/options.ts'));
}

function calibrate() {
  for (const [name, expected] of [
    ['good/map', 'pass'],
    ['good/switch', 'pass'],
    ['bad/fallback', 'fail'],
  ]) {
    test(name, () =>
      inCopy(seed, (dir) => {
        reference(dir, name);
        const result = initial(dir);
        assert.equal(result.functional, true);
        assert.equal(result.coverage, expected, JSON.stringify(result));
      }),
    );
  }
  test('Unrelated compiler errors leave coverage unknown', () =>
    inCopy(seed, (dir) => {
      reference(dir, 'good/map');
      writeFileSync(join(dir, 'src/error.ts'), 'const count: number = "one";');
      assert.equal(initial(dir).coverage, 'unknown');
    }));
  test('Predictions earn one point per matching sequence and none for missing answers', () =>
    inCopy(seed, (dir) => {
      reference(dir, 'good/map');
      const values = ['leader', 'minister'];
      assert.equal(predict(dir, { values, labels: ['领导', '干部'] }).hits, 2);
      assert.equal(predict(dir, { values }).hits, 1);
      assert.equal(predict(dir, {}).hits, 0);
    }));
  test('Adding a role fails the maintenance check if an existing label changes', () =>
    inCopy(seed, (dir) => {
      reference(dir, 'good/map');
      writeFileSync(join(dir, 'src/role.ts'), roles.replace(';', " | 'auditor';"));
      const file = join(dir, 'src/options.ts');
      const source = readFileSync(file, 'utf8').replace(
        '  admin:',
        "  auditor: '审计员',\n  admin:",
      );
      writeFileSync(file, source);
      assert.equal(inCopy(dir, modified).success, true);
      writeFileSync(file, source.replace('管理员', '错误'));
      const result = modified(dir);
      assert.equal(result.added, true);
      assert.match(result.regression, /错误/);
      assert.equal(result.success, false);
    }));
}

const [, , mode, project, answer] = process.argv;
if (!mode) calibrate();
else {
  const run = {
    initial,
    modified,
    predict: (dir) => predict(dir, JSON.parse(readFileSync(answer, 'utf8'))),
  };
  assert(Object.hasOwn(run, mode), 'Expected initial, predict, or modified.');
  console.log(JSON.stringify(inCopy(project, run[mode])));
}
