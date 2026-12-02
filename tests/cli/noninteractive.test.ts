import assert from 'node:assert/strict';
import { access, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

import { setupClaudeCodeCli } from './claude-code-fixture.js';
import { type CliLocale, copyCliPackage, setupCli, startCli } from './codex-fixture.js';

function runWithoutTerminal(
  fixture: Awaited<ReturnType<typeof setupCli>>,
  args: readonly string[],
  locale: CliLocale = { LC_ALL: 'en_US.UTF-8' },
) {
  const execution = startCli(fixture, args, locale);
  execution.child.stdin?.end();
  return execution;
}

for (const client of ['codex', 'claude-code']) {
  for (const { command, error } of [
    { command: 'install', error: /Non-interactive installation requires --yes/ },
    { command: 'uninstall', error: /Non-interactive removal requires --yes/ },
    { command: 'upgrade', error: /Non-interactive upgrade requires --yes/ },
  ]) {
    test(`requires confirmation for ${command} --client ${client} before host access`, async (t) => {
      const fixture = await setupCli(t);
      await assert.rejects(runWithoutTerminal(fixture, [command, '--client', client]), {
        code: 1,
        killed: false,
        stdout: '',
        stderr: error,
      });
      assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
      await assert.rejects(access(fixture.marketplace), { code: 'ENOENT' });
      await assert.rejects(access(fixture.hostLog), { code: 'ENOENT' });
    });
  }
}

test('prints the installation summary and installs Codex with explicit non-interactive confirmation', async (t) => {
  const fixture = await setupCli(t);
  const { stdout, stderr } = await runWithoutTerminal(fixture, [
    'install',
    '--client',
    'codex',
    '--yes',
  ]);

  assert.match(
    stdout,
    /Installation preview[\s\S]*Skills: source-guidance, source-review[\s\S]*Installation complete/,
  );
  assert.ok(stdout.includes(fixture.target));
  assert.match(stdout, /^Candidate version: \d/m);
  assert.match(stdout, /^Planned operation: First installation/m);
  assert.doesNotMatch(stdout, /^(?:Workflows|工作流|ワークフロー):/m);
  assert.match(stdout, /^Required dependencies: Codex CLI/m);
  assert.doesNotMatch(stdout, /Orchestration availability/);
  assert.doesNotMatch(stdout, /Language|Select a client|Apply this installation\?/);
  assert.equal(stderr, '');
  assert.match(
    await readFile(join(fixture.target, '.praxis-install.json'), 'utf8'),
    /"status": "attached"/,
  );
  assert.match(await readFile(fixture.config, 'utf8'), /"enabled":true/);
});

test('blocks installation when the package lacks required guidance even with --yes', async (t) => {
  const fixture = await setupCli(t);
  const candidate = await copyCliPackage(fixture.home);
  await rm(join(candidate.packageDirectory, 'content', 'guidance', 'implementation.md'));

  await assert.rejects(
    runWithoutTerminal({ ...fixture, ...candidate }, ['install', '--client', 'codex', '--yes']),
    {
      code: 1,
      stdout:
        /Installation preview[\s\S]*A required package resource is missing\. \(PACKAGE_RESOURCE_MISSING\)[\s\S]*implementation\.md/,
    },
  );
  assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
  await assert.rejects(access(fixture.marketplace), { code: 'ENOENT' });
  await assert.rejects(access(fixture.hostLog), { code: 'ENOENT' });
});

test('uses Japanese for a confirmed same-version installation with no changes', async (t) => {
  const fixture = await setupCli(t);
  await runWithoutTerminal(fixture, ['install', '--client', 'codex', '--yes']);
  const config = await readFile(fixture.config);
  const recordPath = join(fixture.target, '.praxis-install.json');
  const original = await readFile(recordPath, 'utf8');
  const { version } = JSON.parse(original);
  const before = await stat(recordPath);
  await rm(fixture.hostLog);

  const { stdout, stderr } = await runWithoutTerminal(
    fixture,
    ['install', '--client', 'codex', '--yes', '--lang', 'ja'],
    { LC_ALL: 'zh_CN.UTF-8' },
  );
  assert.ok(stdout.includes(`インストール済みのバージョン: ${version}`));
  assert.ok(stdout.includes(`インストール予定バージョン: ${version}`));
  assert.match(stdout, /^計画した操作: 変更なし/m);
  assert.doesNotMatch(stdout, /^(?:Workflows|工作流|ワークフロー):/m);
  assert.match(stdout, /^必要な依存関係: Codex CLI/m);
  assert.doesNotMatch(stdout, /オーケストレーションの利用可否/);
  assert.match(stdout, /^変更は不要です。$/m);
  assert.doesNotMatch(stdout, /追加ファイルは削除されます|Apply this installation/);
  assert.equal(stderr, '');
  assert.deepEqual(await readFile(fixture.config), config);
  assert.equal(await readFile(recordPath, 'utf8'), original);
  const after = await stat(recordPath);
  assert.deepEqual([after.ino, after.mtimeMs], [before.ino, before.mtimeMs]);
  const calls = (await readFile(fixture.hostLog, 'utf8')).trim().split('\n');
  assert.ok(
    calls.every((call) => call.includes(' list ') || call === 'app-server --listen stdio://'),
  );
});

test('reports current files, version, host state, and reload in English without writing', async (t) => {
  const fixture = await setupCli(t);
  await runWithoutTerminal(fixture, ['install', '--client', 'codex', '--yes']);
  const config = await readFile(fixture.config, 'utf8');
  const recordPath = join(fixture.target, '.praxis-install.json');
  const record = await readFile(recordPath, 'utf8');
  const before = await stat(recordPath);
  const manifest: unknown = JSON.parse(
    await readFile(join(fixture.target, '.codex-plugin/plugin.json'), 'utf8'),
  );
  assert.ok(typeof manifest === 'object' && manifest !== null && 'version' in manifest);
  assert.equal(typeof manifest.version, 'string');
  await rm(fixture.hostLog);

  const { stdout, stderr } = await runWithoutTerminal(
    fixture,
    ['status', '--client', 'codex', '--lang', 'en'],
    {
      LC_ALL: 'zh_CN.UTF-8',
    },
  );

  assert.match(stdout, /Installation status[\s\S]*Client: Codex[\s\S]*Plugin enabled/);
  assert.ok(stdout.includes(`Candidate version: ${manifest.version}`));
  assert.ok(stdout.includes(`Installed version: ${manifest.version}`));
  assert.ok(stdout.includes(`Codex plugin version: ${manifest.version}`));
  assert.match(stdout, /Next step: Reload Codex or start a new session/);
  assert.match(stdout, /Task execution: Unverified/);
  assert.doesNotMatch(stdout, /Language|Select a client|当前安装状态/);
  assert.equal(stderr, '');
  assert.equal(await readFile(fixture.config, 'utf8'), config);
  assert.equal(await readFile(recordPath, 'utf8'), record);
  const after = await stat(recordPath);
  assert.deepEqual([after.ino, after.mtimeMs], [before.ino, before.mtimeMs]);
  assert.equal(
    await readFile(fixture.hostLog, 'utf8'),
    'plugin marketplace list --json\nplugin list --marketplace praxis-local --json\napp-server --listen stdio://\n',
  );
});

test('reports unconfirmed host status and a next step when Codex returns invalid JSON', async (t) => {
  const fixture = await setupCli(t);
  const config = '{"unrelated":"keep me","invalidMarketplaceList":true}\n';
  await writeFile(fixture.config, config);

  const { stdout, stderr } = await runWithoutTerminal(fixture, [
    'status',
    '--client',
    'codex',
    '--lang',
    'zh',
  ]);

  assert.match(stdout, /Codex 状态: 宿主状态未确认/);
  assert.match(stdout, /兼容限制: .*INVALID_HOST_RESPONSE/);
  assert.match(stdout, /下一步: 请检查 Codex CLI 和配置/);
  assert.match(stdout, /任务执行: 未验证/);
  assert.equal(stderr, '');
  assert.equal(await readFile(fixture.config, 'utf8'), config);
  assert.equal(await readFile(fixture.hostLog, 'utf8'), 'plugin marketplace list --json\n');
  await assert.rejects(access(fixture.marketplace), { code: 'ENOENT' });
});

test('reports an ownership conflict in status without changing files', async (t) => {
  const fixture = await setupCli(t);
  await mkdir(fixture.target, { recursive: true });
  const note = join(fixture.target, 'user.txt');
  await writeFile(note, 'Keep this file\n');

  const { stdout, stderr } = await runWithoutTerminal(fixture, [
    'status',
    '--client',
    'codex',
    '--lang',
    'en',
  ]);

  assert.match(stdout, /^Conflicts: .*TARGET_UNOWNED/m);
  assert.match(stdout, /^Next step: Resolve the ownership conflict/m);
  assert.equal(stderr, '');
  assert.equal(await readFile(note, 'utf8'), 'Keep this file\n');
  assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
  await assert.rejects(access(fixture.hostLog), { code: 'ENOENT' });
});

test('requires --yes for non-interactive removal and prints the Japanese warning before removing', async (t) => {
  const fixture = await setupCli(t);
  await runWithoutTerminal(fixture, ['install', '--client', 'codex', '--yes']);
  const config = await readFile(fixture.config, 'utf8');
  const note = join(fixture.target, 'local-note.txt');
  await writeFile(note, 'Only remove on confirmation\n');
  await rm(fixture.hostLog);

  await assert.rejects(runWithoutTerminal(fixture, ['uninstall', '--client', 'codex']), {
    code: 1,
    killed: false,
    stdout: '',
    stderr: /Non-interactive removal requires --yes/,
  });
  assert.equal(await readFile(note, 'utf8'), 'Only remove on confirmation\n');
  assert.equal(await readFile(fixture.config, 'utf8'), config);
  await assert.rejects(access(fixture.hostLog), { code: 'ENOENT' });

  const { stdout, stderr } = await runWithoutTerminal(
    fixture,
    ['uninstall', '--client', 'codex', '--lang=ja', '--yes'],
    { LC_ALL: 'zh_CN.UTF-8' },
  );
  assert.match(
    stdout,
    /アンインストールの概要[\s\S]*手動編集と追加ファイルは削除されます[\s\S]*アンインストールが完了しました/,
  );
  assert.doesNotMatch(stdout, /Language|アンインストールを実行しますか？/);
  assert.equal(stderr, '');
  await assert.rejects(access(fixture.target), { code: 'ENOENT' });
  assert.match(await readFile(fixture.config, 'utf8'), /"unrelated":"keep me"/);
});

test('reports nothing to remove when uninstall is repeated', async (t) => {
  const fixture = await setupCli(t);
  await runWithoutTerminal(fixture, ['install', '--client', 'codex', '--yes']);
  await runWithoutTerminal(fixture, ['uninstall', '--client', 'codex', '--yes']);
  const config = await readFile(fixture.config, 'utf8');
  await rm(fixture.hostLog);

  const { stdout, stderr } = await runWithoutTerminal(fixture, [
    'uninstall',
    '--client',
    'codex',
    '--yes',
  ]);

  assert.match(stdout, /^There is no Praxis installation to remove\.$/m);
  assert.equal(stderr, '');
  assert.equal(await readFile(fixture.config, 'utf8'), config);
  await assert.rejects(access(fixture.target), { code: 'ENOENT' });
  assert.match(await readFile(fixture.hostLog, 'utf8'), /^(?:plugin marketplace list --json\n)+$/);
});

test('prints a Chinese ownership conflict and writes nothing despite --yes', async (t) => {
  const fixture = await setupCli(t);
  await mkdir(fixture.target, { recursive: true });
  const note = join(fixture.target, 'user.txt');
  await writeFile(note, 'Unowned file\n');

  await assert.rejects(
    runWithoutTerminal(fixture, ['install', '--client=codex', '--yes', '--lang', 'zh'], {
      LC_ALL: 'ja_JP.UTF-8',
    }),
    {
      code: 1,
      killed: false,
      stdout: /安装摘要[\s\S]*冲突: 无法核实目标目录属于 Praxis/,
      stderr: '安装失败。\n',
    },
  );
  assert.equal(await readFile(note, 'utf8'), 'Unowned file\n');
  assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
  await assert.rejects(access(join(fixture.target, '.praxis-install.json')), { code: 'ENOENT' });
  await assert.rejects(access(fixture.hostLog), { code: 'ENOENT' });
});

test('localizes help using the explicit language before consulting Codex', async (t) => {
  const fixture = await setupCli(t);
  const { stdout, stderr } = await runWithoutTerminal(fixture, ['--help', '--lang=zh'], {
    LC_ALL: 'ja_JP.UTF-8',
  });

  assert.match(stdout, /^用法: praxis/m);
  assert.match(stdout, /--client codex/);
  assert.doesNotMatch(stdout, /Language|Usage: praxis/);
  assert.equal(stderr, '');
  await assert.rejects(access(fixture.hostLog), { code: 'ENOENT' });
  await assert.rejects(access(fixture.marketplace), { code: 'ENOENT' });
});

test('uses the system language by default and falls back to English for an unsupported locale', async (t) => {
  const fixture = await setupCli(t);

  const japanese = await runWithoutTerminal(fixture, ['status', '--client', 'codex'], {
    LC_ALL: 'ja_JP.UTF-8',
  });
  assert.match(japanese.stdout, /^インストール状況\n[\s\S]*未インストール/);
  assert.equal(japanese.stderr, '');

  const english = await runWithoutTerminal(fixture, ['--help'], { LC_ALL: 'fr_FR.UTF-8' });
  assert.match(english.stdout, /^Usage: praxis/);
  assert.equal(english.stderr, '');
  assert.equal(await readFile(fixture.hostLog, 'utf8'), 'plugin marketplace list --json\n');
  assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
  await assert.rejects(access(fixture.marketplace), { code: 'ENOENT' });
});

for (const { description, locale, heading } of [
  {
    description: 'uses LC_MESSAGES before LANG when LC_ALL is unset',
    locale: { LC_MESSAGES: 'ja_JP.UTF-8', LANG: 'zh_CN.UTF-8' },
    heading: /^使い方: praxis/,
  },
  {
    description: 'uses LANG when LC_ALL and LC_MESSAGES are unset',
    locale: { LANG: 'zh_CN.UTF-8' },
    heading: /^用法: praxis/,
  },
]) {
  test(description, async (t) => {
    const fixture = await setupCli(t);
    const { stdout, stderr } = await runWithoutTerminal(fixture, ['--help'], locale);

    assert.match(stdout, heading);
    assert.equal(stderr, '');
    await assert.rejects(access(fixture.hostLog), { code: 'ENOENT' });
  });
}

for (const { args, locale, error } of [
  {
    args: ['install', '--client', 'codex', '--yes', '--lang=fr'],
    locale: 'zh_CN.UTF-8',
    error: /不支持的语言: fr/,
  },
  {
    args: ['uninstall', '--client', 'codex', '--yes', '--lang', '--help'],
    locale: 'ja_JP.UTF-8',
    error: /オプション --lang には値が必要です/,
  },
  {
    args: ['install', '--yes', '--force', '--lang=ja'],
    locale: 'en_US.UTF-8',
    error: /不明なオプション: --force/,
  },
  {
    args: ['install', '--client', 'codex', '--lang', 'zh'],
    locale: 'en_US.UTF-8',
    error: /非交互安装需要 --yes/,
  },
]) {
  test(`localizes the error for ${args.join(' ')} and does not consult Codex`, async (t) => {
    const fixture = await setupCli(t);

    await assert.rejects(runWithoutTerminal(fixture, args, { LC_ALL: locale }), {
      code: 1,
      killed: false,
      stdout: '',
      stderr: error,
    });
    assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
    await assert.rejects(access(fixture.marketplace), { code: 'ENOENT' });
    await assert.rejects(access(fixture.hostLog), { code: 'ENOENT' });
  });
}

test('Claude removal explains retained files when another scope still uses the plugin', async (t) => {
  const fixture = await setupClaudeCodeCli(t);
  await runWithoutTerminal(fixture, ['install', '--client', 'claude-code', '--yes']);
  const config = JSON.parse(await readFile(fixture.config, 'utf8'));
  const projectPlugin = {
    id: 'praxis@praxis-local',
    scope: 'project',
    enabled: true,
    version: config.hostVersion,
    readFromFolder: fixture.target,
  };
  await writeFile(fixture.config, JSON.stringify({ ...config, otherPlugins: [projectPlugin] }));
  const manifestPath = join(fixture.marketplace, '.claude-plugin', 'marketplace.json');
  const manifest = await readFile(manifestPath, 'utf8');
  const recordPath = join(fixture.target, '.praxis-install.json');
  const record = await readFile(recordPath, 'utf8');
  await rm(fixture.hostLog);
  const { stdout, stderr } = await runWithoutTerminal(fixture, [
    'uninstall',
    '--client',
    'claude-code',
    '--yes',
  ]);
  assert.match(
    stdout,
    /Keep plugin files and the marketplace because another scope still uses Praxis/,
  );
  assert.match(stdout, /Removal complete/);
  assert.doesNotMatch(
    stdout,
    /There is no Praxis installation to remove|will be deleted|Remove the dedicated marketplace/,
  );
  assert.equal(stderr, '');
  assert.equal(await readFile(manifestPath, 'utf8'), manifest);
  assert.deepEqual(JSON.parse(await readFile(recordPath, 'utf8')), {
    ...JSON.parse(record),
    status: 'retained',
  });
  const status = await runWithoutTerminal(fixture, ['status', '--client', 'claude-code']);
  assert.match(status.stdout, /Publication: .*retained/i);
  assert.doesNotMatch(status.stdout, /Published and attached|retry attaching/i);
  const after = JSON.parse(await readFile(fixture.config, 'utf8'));
  assert.equal(after.installed, false);
  assert.equal(after.unrelated, 'keep me');
  assert.deepEqual(after.otherPlugins, [projectPlugin]);
  const calls = await readFile(fixture.hostLog, 'utf8');
  assert.match(calls, /plugin uninstall praxis@praxis-local/);
  assert.doesNotMatch(calls, /marketplace remove/);
});

for (const client of ['codex', 'claude-code'] as const) {
  test(`reports Skills and hook state separately on ${client} install and status`, async (t) => {
    const fixture = client === 'codex' ? await setupCli(t) : await setupClaudeCodeCli(t);
    const installed = await runWithoutTerminal(fixture, ['install', '--client', client, '--yes']);
    const status = await runWithoutTerminal(fixture, ['status', '--client', client]);
    for (const { stdout } of [installed, status]) {
      assert.match(stdout, /Skill files: Files present/);
      assert.match(stdout, /Hook files: Files present/);
      assert.match(stdout, /Hook trust\/policy: Unknown/);
      assert.match(stdout, /UserPromptSubmit/);
      assert.match(stdout, /Explicit Skills: source-guidance, source-review/);
    }
  });
}

test('Codex definition replacement asks for re-trust, script repair alone does not', async (t) => {
  const fixture = await setupCli(t);
  await runWithoutTerminal(fixture, ['install', '--client', 'codex', '--yes']);
  await writeFile(join(fixture.target, 'hooks', 'hooks.json'), '{}\n');
  await rm(join(fixture.target, 'hooks', 'prompt.js'));
  const changed = await runWithoutTerminal(fixture, ['install', '--client', 'codex', '--yes']);
  assert.match(changed.stdout, /Hook definitions changed.*trust.*again/i);
  await rm(join(fixture.target, 'hooks', 'prompt.js'));
  const repaired = await runWithoutTerminal(fixture, ['install', '--client', 'codex', '--yes']);
  assert.match(repaired.stdout, /Repair missing files/);
  assert.doesNotMatch(repaired.stdout, /Hook definitions changed/);
  await access(join(fixture.target, 'hooks', 'prompt.js'));
});

test('Claude hook policy disables automatic requests while Skill files remain complete', async (t) => {
  const fixture = await setupClaudeCodeCli(t);
  await mkdir(join(fixture.home, '.claude'), { recursive: true });
  await writeFile(join(fixture.home, '.claude', 'settings.json'), '{"disableAllHooks":true}');
  const result = await runWithoutTerminal(fixture, ['install', '--client', 'claude-code', '--yes']);
  assert.match(result.stdout, /Skill files: Files present \(Plugin enabled\)/);
  assert.match(result.stdout, /Hook trust\/policy: Disabled/);
  assert.match(result.stdout, /Ordinary requests: Automatic triggering is disabled/);
});

test('Claude hook settings respect local overrides and unreadable policy remains unknown', async (t) => {
  const fixture = await setupClaudeCodeCli(t);
  await mkdir(join(fixture.home, '.claude'), { recursive: true });
  await writeFile(join(fixture.home, '.claude', 'settings.json'), '{"disableAllHooks":true}');
  const local = join(fixture.home, '.claude', 'settings.local.json');
  await writeFile(local, '{"disableAllHooks":false}');
  const installed = await runWithoutTerminal(fixture, [
    'install',
    '--client',
    'claude-code',
    '--yes',
  ]);
  assert.match(installed.stdout, /Hook trust\/policy: Unknown/);
  await writeFile(local, '{');
  const status = await runWithoutTerminal(fixture, ['status', '--client', 'claude-code']);
  assert.match(status.stdout, /Hook trust\/policy: Unknown/);
  assert.match(status.stdout, /Skill files: Files present/);
});

test('Claude repairs a missing hook script at the same version', async (t) => {
  const fixture = await setupClaudeCodeCli(t);
  await runWithoutTerminal(fixture, ['install', '--client', 'claude-code', '--yes']);
  const script = join(fixture.target, 'hooks', 'prompt.js');
  await rm(script);
  const before = await runWithoutTerminal(fixture, ['status', '--client', 'claude-code']);
  assert.match(before.stdout, /Hook files: Files missing/);
  assert.match(before.stdout, /Skill files: Files present/);
  const result = await runWithoutTerminal(fixture, ['install', '--client', 'claude-code', '--yes']);
  assert.match(result.stdout, /Repair missing files/);
  await access(script);
  assert.match(result.stdout, /Hook files: Files present/);
});
