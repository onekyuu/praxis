import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const ENTRY = fileURLToPath(new URL('../../src/index.js', import.meta.url));
const CLI = new URL('../../src/cli.js', import.meta.url).href;
const execFileAsync = promisify(execFile);

async function runNode(t: TestContext, args: readonly string[], keepStdinOpen = false) {
  const directory = await mkdtemp(join(tmpdir(), 'praxis-commands-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const execution = execFileAsync(process.execPath, [...args], {
    cwd: directory,
    env: {
      ...process.env,
      HOME: directory,
      USERPROFILE: directory,
      CODEX_HOME: directory,
      LC_ALL: 'en_US.UTF-8',
    },
    timeout: 5_000,
  });
  if (!keepStdinOpen) {
    execution.child.stdin?.end();
  }
  return { directory, execution };
}

async function runPraxis(t: TestContext, args: readonly string[]) {
  return runNode(t, [ENTRY, ...args]);
}

test('prints formal CLI usage and exits without entering the template prompts', async (t) => {
  const { directory, execution } = await runPraxis(t, ['--help']);
  const { stdout, stderr } = await execution;

  assert.match(stdout, /Usage: praxis/);
  assert.doesNotMatch(stdout, /role-models/);
  for (const command of ['install', 'status', 'uninstall']) {
    assert.match(stdout, new RegExp(`\\b${command}\\b`));
  }
  assert.doesNotMatch(stdout, /请输入项目名称|请选择项目模板/);
  assert.equal(stderr, '');
  assert.deepEqual(await readdir(directory), []);
});

test('帮助列出升级选项和非交互确认要求', async (t) => {
  const { execution } = await runPraxis(t, ['upgrade', '--help']);
  const { stdout, stderr } = await execution;
  assert.match(stdout, /upgrade --client codex\|claude-code\|pi \[--yes\] \[--lang zh\|ja\|en\]/);
  assert.match(stdout, /Non-interactive upgrade requires --yes/);
  assert.equal(stderr, '');
});

const PRINT_COMMAND = `
  const { runCli } = await import(process.argv[1]);
  process.exitCode = await runCli(process.argv.slice(2), async (command) => {
    console.log(JSON.stringify(command));
  });
`;

for (const { args, expected } of [
  {
    args: ['install', '--client', 'codex', '--yes', '--lang=ja'],
    expected: { name: 'install', client: 'codex', yes: true, lang: 'ja' },
  },
  {
    args: ['status', '--client', 'codex', '--lang', 'en'],
    expected: { name: 'status', client: 'codex', lang: 'en' },
  },
  {
    args: ['uninstall', '--client', 'codex', '--yes', '--lang', 'zh'],
    expected: { name: 'uninstall', client: 'codex', yes: true, lang: 'zh' },
  },
  {
    args: ['uninstall', '--client', 'codex'],
    expected: { name: 'uninstall', client: 'codex', yes: false },
  },
  {
    args: ['upgrade', '--client', 'codex', '--yes', '--lang=ja'],
    expected: { name: 'upgrade', client: 'codex', yes: true, lang: 'ja' },
  },
]) {
  test(`dispatches ${args.join(' ')} with its parsed arguments`, async (t) => {
    const { execution } = await runNode(t, [
      '--input-type=module',
      '--eval',
      PRINT_COMMAND,
      '--',
      CLI,
      ...args,
    ]);
    const { stdout, stderr } = await execution;
    assert.deepEqual(JSON.parse(stdout), expected);
    assert.equal(stderr, '');
  });
}

test('rejects a confirmation flag on the status command before dispatch', async (t) => {
  const { execution } = await runNode(t, [
    '--input-type=module',
    '--eval',
    PRINT_COMMAND,
    '--',
    CLI,
    'status',
    '--yes',
  ]);

  await assert.rejects(execution, {
    code: 1,
    killed: false,
    stdout: '',
    stderr: /--yes.*status/,
  });
});

test('rejects an unsupported language even when help is requested', async (t) => {
  const { execution } = await runPraxis(t, ['--help', '--lang', 'fr']);

  await assert.rejects(execution, {
    code: 1,
    killed: false,
    stdout: '',
    stderr: /Unsupported language: fr/,
  });
});

for (const { args, error } of [
  { args: ['upgrade', '--client', 'codex'], error: /Non-interactive upgrade requires --yes/ },
  { args: ['upgrade', '--client', 'codex', '--lang', 'zh'], error: /非交互升级需要 --yes/ },
  { args: ['upgrade', '--client', 'codex', '--lang', 'ja'], error: /非対話.*--yes/ },
  { args: ['install', '--force'], error: /Unknown option.*--force/ },
  { args: ['install', '--client'], error: /--client.*argument/ },
  { args: ['install', '--client', 'unknown'], error: /Unsupported client: unknown/ },
  { args: ['status', '--lang'], error: /--lang.*argument/ },
  { args: ['status', 'extra'], error: /Unexpected argument: extra/ },
]) {
  test(`rejects ${args.join(' ')} without writing to the isolated directory`, async (t) => {
    const { directory, execution } = await runPraxis(t, args);

    await assert.rejects(execution, {
      code: 1,
      killed: false,
      stdout: '',
      stderr: error,
    });
    assert.deepEqual(await readdir(directory), []);
  });
}

test('shows usage for a subcommand help flag without requiring confirmation', async (t) => {
  const { execution } = await runPraxis(t, ['install', '-h']);
  const { stdout, stderr } = await execution;

  assert.match(stdout, /Usage: praxis/);
  assert.equal(stderr, '');
});

test('reports a command failure on stderr and returns exit code 1', async (t) => {
  const program = `
    const { runCli } = await import(process.argv[1]);
    process.exitCode = await runCli(['install', '--client', 'codex'], async () => {
      throw new Error('Codex registration failed.');
    });
  `;
  const { execution } = await runNode(t, ['--input-type=module', '--eval', program, '--', CLI]);

  await assert.rejects(execution, {
    code: 1,
    killed: false,
    stdout: '',
    stderr: 'Codex registration failed.\n',
  });
});

test('returns exit code 130 when Ctrl-C interrupts a command prompt', async (t) => {
  const program = `
    const { runCli } = await import(process.argv[1]);
    const { input } = await import(process.argv[2]);
    process.exitCode = await runCli(['install', '--client', 'codex'], async () => {
      await input({ message: 'Interrupt this prompt' });
    });
  `;
  const { execution } = await runNode(
    t,
    ['--input-type=module', '--eval', program, '--', CLI, import.meta.resolve('@inquirer/prompts')],
    true,
  );
  let output = '';
  let interrupted = false;
  execution.child.stdout?.on('data', (chunk: Buffer) => {
    output += chunk.toString();
    if (!interrupted && output.includes('Interrupt this prompt')) {
      interrupted = true;
      execution.child.stdin?.write('\u0003');
    }
  });

  await assert.rejects(execution, { code: 130, killed: false, signal: null, stderr: '' });
  assert.equal(interrupted, true);
});

for (const client of ['codex', 'claude-code']) {
  for (const suffix of [
    [],
    ['inspect'],
    ['preview'],
    ['apply'],
    ['--help'],
    ['inspect', '--help'],
  ]) {
    const args = ['role-models', ...suffix, '--client', client];
    test(`rejects retired command ${args.join(' ')} while stdin is open`, async (t) => {
      const { execution } = await runNode(t, [ENTRY, ...args], true);
      await assert.rejects(execution, {
        code: 1,
        killed: false,
        stdout: '',
        stderr: /^Unknown command: role-models\n$/,
      });
    });
  }
}

for (const command of ['install', 'status', 'uninstall', 'upgrade']) {
  for (const client of ['codex', 'claude-code']) {
    test(`dispatches explicit ${client} for ${command}`, async (t) => {
      const { execution } = await runNode(t, [
        '--input-type=module',
        '--eval',
        PRINT_COMMAND,
        '--',
        CLI,
        command,
        '--client',
        client,
      ]);
      const { stdout, stderr } = await execution;
      const parsed = JSON.parse(stdout);
      assert.equal(parsed.client, client);
      assert.equal(parsed.name, command);
      assert.equal(stderr, '');
    });
  }
  for (const suffix of [
    [],
    ['--client'],
    ['--client', '--yes'],
    ['--client='],
    ['--client', 'unknown'],
  ]) {
    test(`rejects invalid client ${JSON.stringify(suffix)} for ${command} before dispatch`, async (t) => {
      const { directory, execution } = await runNode(t, [
        '--input-type=module',
        '--eval',
        PRINT_COMMAND,
        '--',
        CLI,
        command,
        ...suffix,
      ]);
      await assert.rejects(execution, {
        code: 1,
        killed: false,
        stdout: '',
        stderr: /Usage: praxis/,
      });
      assert.deepEqual(await readdir(directory), []);
    });
  }
}

for (const client of ['codex', 'claude-code']) {
  for (const name of ['install', 'upgrade', 'uninstall']) {
    test(`accepts non-interactive confirmation for ${name} on ${client}`, async (t) => {
      const { execution } = await runNode(t, [
        '--input-type=module',
        '--eval',
        PRINT_COMMAND,
        '--',
        CLI,
        name,
        '--client',
        client,
        '--yes',
      ]);
      assert.deepEqual(JSON.parse((await execution).stdout), { name, client, yes: true });
    });
  }
  test(`rejects confirmation for status on ${client}`, async (t) => {
    const { execution } = await runPraxis(t, ['status', '--client', client, '--yes']);
    await assert.rejects(execution, { code: 1, stdout: '', stderr: /--yes/ });
  });
}
for (const { lang, error, heading } of [
  {
    lang: 'en',
    error: /Specify --client codex, --client claude-code or --client pi/,
    heading: /Usage: praxis/,
  },
  {
    lang: 'zh',
    error: /请指定 --client codex、--client claude-code 或 --client pi/,
    heading: /用法: praxis/,
  },
  {
    lang: 'ja',
    error: /--client codex、--client claude-code または --client pi を指定/,
    heading: /使い方: praxis/,
  },
]) {
  test(`localizes required-client usage in ${lang}`, async (t) => {
    const { execution } = await runPraxis(t, ['status', '--lang', lang]);
    await assert.rejects(execution, (failure: unknown) => {
      assert.ok(
        failure instanceof Error && 'stderr' in failure && typeof failure.stderr === 'string',
      );
      assert.match(failure.stderr, error);
      assert.match(failure.stderr, heading);
      return true;
    });
  });
}
