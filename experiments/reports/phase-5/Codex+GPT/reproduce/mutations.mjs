import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { candidate, emit, groups, run, suite } from './common.mjs';

function mutations(group) {
  const a = group === 'a';
  const api = a ? 'src/mock-api.ts' : 'src/mock/api.ts';
  const users =
    (a ? 'visibleUsers(state, actor)' : 'visibleUsers(state, actor, {})') +
    '.filter(user => user.role !== null)';
  const guard = a ? 'prior.attemptCount' : '(previous?.attemptCount ?? 0)';
  return [
    ['distinct', api, `new Set(${users}.map(user => user.id)).size`, `${users}.length`],
    [
      'calendar',
      a ? 'src/format.ts' : 'src/mock/time.ts',
      'return displayTime(value).slice(0, 10)',
      'return new Date(value).toISOString().slice(0, 10)',
    ],
    ['retry', a ? api : 'src/mock/deliveries.ts', guard + ' >= 3', guard + ' >= 4'],
    ['quotes', a ? 'src/format.ts' : 'src/export.ts', `.replaceAll('"', '""')`, ''],
  ];
}

const results = {};
for (const group of groups) {
  const cwd = await mkdtemp(path.join(tmpdir(), 'schedule-eval-'));
  try {
    await cp(candidate(group), cwd, {
      recursive: true,
      filter: (file) => !['node_modules', 'dist', '.git'].includes(path.basename(file)),
    });
    await symlink(
      path.join(candidate(group), 'node_modules'),
      path.join(cwd, 'node_modules'),
      'junction',
    );
    const files = [group === 'a' ? 'test/mock-api.test.ts' : 'test/mock.test.mjs'];
    const tests = { baseline: await suite(cwd, files) };
    assert.equal(tests.baseline.exit, 0);
    assert.ok(tests.baseline.tests > 0);
    for (const [name, file, before, after] of mutations(group)) {
      const target = path.join(cwd, file);
      const original = await readFile(target, 'utf8');
      assert.equal(
        original.split(before).length - 1,
        1,
        `Unique mutation anchor: ${group}/${name}`,
      );
      try {
        await writeFile(target, original.replace(before, after));
        tests[name] = await suite(cwd, files);
        assert.ok(tests[name].tests > 0);
      } finally {
        await writeFile(target, original);
      }
    }
    const config = await run(
      process.execPath,
      [
        '-e',
        `const ts = require('typescript');
const config = ts.getParsedCommandLineOfConfigFile('tsconfig.json', {}, {
  ...ts.sys,
  onUnRecoverableConfigFileDiagnostic: () => { throw Error('Invalid config'); },
});
const program = ts.createProgram(config.fileNames, config.options);
console.log(JSON.stringify({
  version: ts.version,
  diagnostics: program.getOptionsDiagnostics().map(diagnostic => diagnostic.code),
}));`,
      ],
      cwd,
    );
    assert.equal(config.exit, 0);
    const noEmit = await run(
      process.execPath,
      ['node_modules/typescript/bin/tsc', '-p', 'tsconfig.json', '--noEmit'],
      cwd,
    );
    results[group] = {
      mockSuite: tests,
      rawProject: JSON.parse(config.output),
      tscNoEmit: noEmit.exit,
    };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
emit(results);
for (const group of groups) {
  assert.deepEqual(
    ['distinct', 'calendar', 'retry', 'quotes'].map((name) => results[group].mockSuite[name].exit),
    group === 'a' ? [1, 0, 0, 1] : [1, 1, 1, 0],
  );
  assert.deepEqual(results[group].rawProject.diagnostics, [5096]);
  assert.equal(results[group].tscNoEmit, 0);
}
