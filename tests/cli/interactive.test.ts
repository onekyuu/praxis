import assert from 'node:assert/strict';
import { access, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';

import { copyCliPackage, setupCli, startCli } from './codex-fixture.js';
import { installedVersion, npmWrites, setupUpgrade } from './upgrade-fixture.js';

const TERMINAL_INPUT =
  'data:text/javascript,Object.defineProperty(process.stdin,"isTTY",{value:true});Object.defineProperty(process.stdout,"isTTY",{value:true})';

function launch(
  fixture: Awaited<ReturnType<typeof setupCli>>,
  command: string,
  locale: string,
  client = 'codex',
) {
  const execution = startCli(fixture, [command, '--client', client], { LC_ALL: locale }, [
    '--import',
    TERMINAL_INPUT,
  ]);
  let output = '';
  let readOffset = 0;
  let finished = false;
  execution.child.stdout?.on('data', (chunk: string) => {
    output += chunk;
  });
  void execution.then(
    () => {
      finished = true;
    },
    () => {
      finished = true;
    },
  );
  async function waitFor(text: string): Promise<void> {
    while (!output.includes(text, readOffset) && !finished) {
      await delay(5);
    }
    const index = output.indexOf(text, readOffset);
    assert.ok(index >= 0, `Expected ${text} in CLI output:\n${output}`);
    readOffset = index + text.length;
  }
  function type(keys: string): void {
    execution.child.stdin?.write(keys);
  }
  return { execution, waitFor, type };
}

test('在语言菜单取消升级后保留安装和宿主状态', async (t) => {
  const fixture = await setupCli(t);
  const cli = launch(fixture, 'upgrade', 'en_US.UTF-8');
  await cli.waitFor('❯ English');
  cli.type('\u001b[B');
  await cli.waitFor('❯ 取消 / キャンセル / Cancel');
  cli.type('\n');

  const { stdout, stderr } = await cli.execution;
  assert.match(stdout, /Upgrade cancelled/);
  assert.equal(stderr, '');
  assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
  assert.deepEqual((await readdir(fixture.home)).sort(), ['.codex', 'bin']);
});

test('在升级摘要后取消时不更新 npm 或 Codex', async (t) => {
  const fixture = await setupUpgrade(t);
  const cli = launch(fixture, 'upgrade', 'en_US.UTF-8');
  await cli.waitFor('❯ English');
  cli.type('\n');
  await cli.waitFor('Target version: 0.3.0');
  await cli.waitFor('Apply this upgrade?');
  cli.type('n\n');

  const { stdout, stderr } = await cli.execution;
  assert.match(stdout, /Upgrade cancelled/);
  assert.equal(stderr, '');
  assert.equal(await installedVersion(fixture.packageDirectory), '0.2.0');
  assert.deepEqual(await npmWrites(fixture.npmLog), []);
  assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
  await assert.rejects(access(fixture.target), { code: 'ENOENT' });
});

test('确认升级前全局包被同版本替换时保留替换后的安装', async (t) => {
  const fixture = await setupUpgrade(t, { newVersion: '0.2.0' });
  const cli = launch(fixture, 'upgrade', 'en_US.UTF-8');
  await cli.waitFor('❯ English');
  cli.type('\n');
  await cli.waitFor('Apply this upgrade?');

  await writeFile(join(fixture.candidate, 'keep.txt'), 'replacement');
  await rename(fixture.packageDirectory, `${fixture.packageDirectory}.before-confirmation`);
  await rename(fixture.candidate, fixture.packageDirectory);
  cli.type('y\n');

  await assert.rejects(cli.execution, { code: 1, stderr: /UPGRADE_PREVIEW_CHANGED/ });
  assert.deepEqual(await npmWrites(fixture.npmLog), []);
  assert.equal(await readFile(join(fixture.packageDirectory, 'keep.txt'), 'utf8'), 'replacement');
  assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
  await assert.rejects(access(fixture.target), { code: 'ENOENT' });
});

test('cancels at confirmation with exit code 0 and leaves the installation and host untouched', async (t) => {
  const fixture = await setupCli(t);
  const cli = launch(fixture, 'install', 'en_US.UTF-8');

  await cli.waitFor('Language');
  cli.type('\n');
  await cli.waitFor('Apply this installation?');
  cli.type('n\n');

  const { stdout, stderr } = await cli.execution;
  assert.match(stdout, /Installation cancelled/);
  assert.equal(stderr, '');
  assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
  await assert.rejects(access(fixture.marketplace), { code: 'ENOENT' });
  assert.deepEqual(
    (await readFile(fixture.hostLog, 'utf8'))
      .trim()
      .split('\n')
      .filter((call) => !call.includes(' list ') && !call.endsWith(' --help')),
    [],
  );
  assert.deepEqual((await readdir(fixture.home)).sort(), ['.codex', 'bin', 'host-calls.log']);
});

test('shows the complete installation preview and publishes only after confirmation', async (t) => {
  const fixture = await setupCli(t);
  const cli = launch(fixture, 'install', 'en_US.UTF-8');

  await cli.waitFor('Language');
  cli.type('\n');
  await cli.waitFor('Current installation: Not installed');
  await cli.waitFor('Installation preview');
  await cli.waitFor(
    'Skills: debug, develop, investigate, review, setup-git, setup-models, setup-project, verify',
  );
  await cli.waitFor('README.md');
  await cli.waitFor('Orchestration availability depends on the current Codex session.');
  await cli.waitFor(fixture.target);
  await cli.waitFor('Apply this installation?');

  await assert.rejects(access(fixture.target), { code: 'ENOENT' });
  assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
  cli.type('y\n');

  const { stdout, stderr } = await cli.execution;
  assert.match(stdout, /Installation complete/);
  assert.equal(stderr, '');
  assert.match(
    await readFile(join(fixture.target, '.praxis-install.json'), 'utf8'),
    /"status": "attached"/,
  );
  assert.match(await readFile(fixture.config, 'utf8'), /"enabled":true/);
});

test('blocks interactive installation before confirmation if the package lacks orchestration', async (t) => {
  const fixture = await setupCli(t);
  const candidate = await copyCliPackage(fixture.home);
  await rm(join(candidate.packageDirectory, 'content', 'workflows', 'orchestration.md'));
  const cli = launch({ ...fixture, ...candidate }, 'install', 'en_US.UTF-8');
  await cli.waitFor('Language');
  cli.type('\n');

  await assert.rejects(cli.execution, (error: Error & { code?: number; stdout?: string }) => {
    assert.equal(error.code, 1);
    assert.match(error.stdout ?? '', /PACKAGE_RESOURCE_MISSING[\s\S]*orchestration\.md/);
    assert.doesNotMatch(error.stdout ?? '', /Apply this installation\?/);
    return true;
  });
  assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
  await assert.rejects(access(fixture.marketplace), { code: 'ENOENT' });
  assert.doesNotMatch(await readFile(fixture.hostLog, 'utf8'), /^plugin (?:marketplace )?add\b/m);
});

test('asks for a new preview when an unowned target appears at confirmation', async (t) => {
  const fixture = await setupCli(t);
  const cli = launch(fixture, 'install', 'en_US.UTF-8');
  await cli.waitFor('Language');
  cli.type('\n');
  await cli.waitFor('Apply this installation?');
  const note = join(fixture.target, 'notes.txt');
  await mkdir(fixture.target, { recursive: true });
  await writeFile(note, 'preserve local edit');

  cli.type('y\n');

  await assert.rejects(cli.execution, (error: Error & { stderr?: string }) => {
    assert.match(error.stderr ?? '', /TARGET_UNOWNED/);
    assert.match(error.stderr ?? '', /Run the installation again/);
    return true;
  });
  assert.equal(await readFile(note, 'utf8'), 'preserve local edit');
  assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
});

test('warns about local edits before removing an owned plugin', async (t) => {
  const fixture = await setupCli(t);
  const install = launch(fixture, 'install', 'en_US.UTF-8');
  await install.waitFor('Language');
  install.type('\n');
  await install.waitFor('Apply this installation?');
  install.type('y\n');
  await install.execution;

  const note = join(fixture.target, 'local-notes.txt');
  await writeFile(note, 'local changes\n');
  const original = await readFile(fixture.config, 'utf8');
  const record = join(fixture.target, '.praxis-install.json');
  const originalRecord = await readFile(record, 'utf8');
  const before = await stat(record);

  const cancelled = launch(fixture, 'uninstall', 'en_US.UTF-8');
  await cancelled.waitFor('Language');
  cancelled.type('\n');
  await cancelled.waitFor('Removal preview');
  await cancelled.waitFor(
    'Manual edits and extra files in the generated plugin directory will be deleted.',
  );
  await cancelled.waitFor('Apply this removal?');
  cancelled.type('n\n');
  assert.match((await cancelled.execution).stdout, /Removal cancelled/);
  assert.equal(await readFile(record, 'utf8'), originalRecord);
  const after = await stat(record);
  assert.deepEqual([after.ino, after.mtimeMs], [before.ino, before.mtimeMs]);
  assert.equal(await readFile(fixture.config, 'utf8'), original);

  const removal = launch(fixture, 'uninstall', 'en_US.UTF-8');
  await removal.waitFor('Language');
  removal.type('\n');
  await removal.waitFor('Apply this removal?');
  assert.equal(await readFile(note, 'utf8'), 'local changes\n');
  removal.type('y\n');

  const { stdout, stderr } = await removal.execution;
  assert.match(stdout, /Removal complete/);
  assert.equal(stderr, '');
  await assert.rejects(access(fixture.target), { code: 'ENOENT' });
  assert.match(await readFile(fixture.config, 'utf8'), /"unrelated":"keep me"/);
});

test('highlights Japanese by locale and uses Chinese throughout after changing the language', async (t) => {
  const fixture = await setupCli(t);
  const cli = launch(fixture, 'install', 'ja_JP.UTF-8');

  await cli.waitFor('❯ 日本語');
  await assert.rejects(access(fixture.hostLog), { code: 'ENOENT' });
  cli.type('\u001b[A');
  await cli.waitFor('❯ 中文');
  cli.type('\n');
  await cli.waitFor('安装摘要');
  await cli.waitFor('确认执行安装？');
  cli.type('是\n');

  const { stdout, stderr } = await cli.execution;
  assert.match(stdout, /安装完成/);
  assert.match(stdout, /^候选版本: \d/m);
  assert.match(stdout, /^计划动作: 首次安装/m);
  assert.match(stdout, /^工作流: .*verify\.md/m);
  assert.match(stdout, /^必要依赖: Codex CLI/m);
  assert.doesNotMatch(stdout, /Installation preview|Apply this installation\?/);
  assert.equal(stderr, '');
});

test('blocks an invalid packaged reference before interactive confirmation', async (t) => {
  const fixture = await setupCli(t);
  const candidate = await copyCliPackage(fixture.home);
  await writeFile(
    join(candidate.packageDirectory, 'content', 'workflows', 'verify.md'),
    '[Missing](missing.md)\n',
  );
  const cli = launch({ ...fixture, ...candidate }, 'install', 'zh_CN.UTF-8');
  await cli.waitFor('❯ 中文');
  cli.type('\n');

  await assert.rejects(cli.execution, (error: unknown) => {
    assert.ok(error instanceof Error && 'code' in error && 'stdout' in error);
    assert.equal(error.code, 1);
    assert.ok(typeof error.stdout === 'string');
    assert.match(
      error.stdout,
      /安装摘要[\s\S]*包内资源引用无效。 \(INVALID_PLUGIN_REFERENCE\)[\s\S]*verify\.md: missing\.md/,
    );
    assert.doesNotMatch(error.stdout, /确认执行安装/);
    return true;
  });
  assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
  assert.equal(await readFile(fixture.hostLog, 'utf8'), 'plugin marketplace list --json\n');
  await assert.rejects(access(fixture.marketplace), { code: 'ENOENT' });
});

test('falls back to English for an unsupported locale and cancels before checking Codex', async (t) => {
  const fixture = await setupCli(t);
  const cli = launch(fixture, 'uninstall', 'fr_FR.UTF-8');

  await cli.waitFor('❯ English');
  cli.type('\u001b[B');
  await cli.waitFor('❯ 取消 / キャンセル / Cancel');
  cli.type('\n');

  const { stdout, stderr } = await cli.execution;
  assert.match(stdout, /Removal cancelled/);
  assert.equal(stderr, '');
  assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
  await assert.rejects(access(fixture.hostLog), { code: 'ENOENT' });
  await assert.rejects(access(fixture.marketplace), { code: 'ENOENT' });
});

test('reports a confirmed installation failure in the selected language and preserves pending ownership', async (t) => {
  const fixture = await setupCli(t);
  const config = '{"unrelated":"keep me","rejectRegistration":true}\n';
  await writeFile(fixture.config, config);
  const cli = launch(fixture, 'install', 'en_US.UTF-8');

  await cli.waitFor('❯ English');
  cli.type('\u001b[A');
  await cli.waitFor('❯ 日本語');
  cli.type('\n');
  await cli.waitFor('インストールの概要');
  await cli.waitFor('インストールを実行しますか？');
  cli.type('はい\n');

  await assert.rejects(cli.execution, {
    code: 1,
    killed: false,
    stderr:
      /インストールに失敗しました。\nCodex のポリシーにより操作が拒否されました。[\s\S]*インストールをもう一度実行してください。/,
  });
  assert.match(
    await readFile(join(fixture.target, '.praxis-install.json'), 'utf8'),
    /"status": "pending"/,
  );
  assert.equal(await readFile(fixture.config, 'utf8'), config);
});

test('shows the target ownership conflict in Chinese before the confirmation step', async (t) => {
  const fixture = await setupCli(t);
  const note = join(fixture.target, 'notes.txt');
  await mkdir(fixture.target, { recursive: true });
  await writeFile(note, 'keep the existing directory\n');
  const cli = launch(fixture, 'install', 'zh_TW.UTF-8');

  await cli.waitFor('❯ 中文');
  cli.type('\n');

  await assert.rejects(cli.execution, {
    code: 1,
    killed: false,
    stdout: /冲突: 无法核实目标目录属于 Praxis。 \(TARGET_UNOWNED\)/,
    stderr: '安装失败。\n',
  });
  assert.equal(await readFile(note, 'utf8'), 'keep the existing directory\n');
  assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
  await assert.rejects(access(fixture.hostLog), { code: 'ENOENT' });
});

for (const terminal of [false, true]) {
  for (const command of [
    ['install'],
    ['status'],
    ['upgrade'],
    ['uninstall'],
    ['role-models', 'inspect'],
    ['role-models', 'preview'],
    ['role-models', 'apply'],
  ]) {
    for (const suffix of [[], ['--client'], ['--client='], ['--client', 'unknown']]) {
      test(`rejects ${command.join(' ')} ${suffix.join(' ')} with terminal=${terminal} before prompts or host access`, async (t) => {
        const fixture = await setupCli(t);
        const execution = startCli(
          fixture,
          [...command, ...suffix],
          { LC_ALL: 'en_US.UTF-8' },
          terminal ? ['--import', TERMINAL_INPUT] : [],
        );
        execution.child.stdin?.end();
        await assert.rejects(execution, {
          code: 1,
          killed: false,
          stdout: '',
          stderr: /Usage: praxis/,
        });
        assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
        await assert.rejects(access(fixture.hostLog), { code: 'ENOENT' });
        await assert.rejects(access(fixture.marketplace), { code: 'ENOENT' });
        assert.deepEqual((await readdir(fixture.home)).sort(), ['.codex', 'bin']);
      });
    }
  }
}

for (const command of ['install', 'uninstall', 'upgrade']) {
  test(`allows an explicit Claude target and cancels ${command} before host access`, async (t) => {
    const fixture = await setupCli(t);
    const cli = launch(fixture, command, 'en_US.UTF-8', 'claude-code');
    await cli.waitFor('❯ English');
    cli.type('\u001b[B');
    await cli.waitFor('❯ 取消 / キャンセル / Cancel');
    cli.type('\n');
    const { stdout, stderr } = await cli.execution;
    assert.match(stdout, /cancelled/);
    assert.doesNotMatch(stdout, /Select a client/);
    assert.equal(stderr, '');
    assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
    await assert.rejects(access(fixture.hostLog), { code: 'ENOENT' });
    assert.deepEqual((await readdir(fixture.home)).sort(), ['.codex', 'bin']);
  });
}
