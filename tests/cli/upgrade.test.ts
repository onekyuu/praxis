import assert from 'node:assert/strict';
import {
  access,
  appendFile,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

import { installedVersion, npmWrites, runCommand, setupUpgrade } from './upgrade-fixture.js';

for (const latest of ['0.3.0', ['0.3.0']] satisfies (string | [string])[]) {
  test(`在当前 npm 全局前缀更新到已确认的精确版本（${JSON.stringify(latest)}）`, async (t) => {
    const fixture = await setupUpgrade(t, { latest });
    const { stdout, stderr } = await runCommand(fixture);

    assert.equal(await installedVersion(fixture.packageDirectory), '0.3.0');
    assert.deepEqual(await npmWrites(fixture.npmLog), [
      ['install', '--global', '--prefix', fixture.prefix, '@onekyuu/praxis@0.3.0'],
    ]);
    assert.match(stdout, /CLI version: 0\.3\.0/);
    assert.match(stdout, /No Codex plugin to synchronize/);
    assert.equal(stderr, '');
    await assert.rejects(access(fixture.target), { code: 'ENOENT' });
    await assert.rejects(access(fixture.newEntryLog), { code: 'ENOENT' });
  });
}

for (const latest of ['0.2.0', '0.1.9']) {
  test(`目标 ${latest} 与当前版本相同或更旧时保留现有 CLI`, async (t) => {
    const fixture = await setupUpgrade(t, { latest });
    const { stdout } = await runCommand(fixture);
    assert.match(stdout, latest === '0.2.0' ? /No changes needed/ : /downgrade/i);
    assert.equal(await installedVersion(fixture.packageDirectory), '0.2.0');
    assert.deepEqual(await npmWrites(fixture.npmLog), []);
  });
}

test('链接到全局目录之外的包无法升级', async (t) => {
  const fixture = await setupUpgrade(t, { linked: true });
  await assert.rejects(runCommand(fixture), { code: 1, stderr: /npm global installation/i });
  assert.equal(await installedVersion(fixture.packageDirectory), '0.2.0');
  assert.deepEqual(await npmWrites(fixture.npmLog), []);
  await assert.rejects(access(fixture.hostLog), { code: 'ENOENT' });
});

for (const failure of ['E401', 'ENOTFOUND', 'install'] as const) {
  test(`npm ${failure} 失败时报告阶段和已核实版本`, async (t) => {
    const fixture = await setupUpgrade(t, { failure });
    await assert.rejects(runCommand(fixture), {
      code: 1,
      stderr:
        /^(?=.*(?:Registry query|npm installation))(?=.*CLI version: 0\.2\.0)(?=.*(?:E401|ENOTFOUND|EACCES))(?!.*secret-token)/s,
    });
    assert.equal(await installedVersion(fixture.packageDirectory), '0.2.0');
    assert.equal((await npmWrites(fixture.npmLog)).length, failure === 'install' ? 1 : 0);
    assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
    await assert.rejects(access(fixture.target), { code: 'ENOENT' });
  });
}

for (const latest of [[], ['0.2.1', '0.3.0'], 'invalid', '0.3.0-rc.1'] as const) {
  test(`npm latest 返回 ${JSON.stringify(latest)} 时停止升级且不写入`, async (t) => {
    const fixture = await setupUpgrade(t, { latest });
    await assert.rejects(runCommand(fixture), {
      code: 1,
      stderr: /Registry query failed\. \(INVALID_VERSION\)/,
    });
    assert.equal(await installedVersion(fixture.packageDirectory), '0.2.0');
    assert.deepEqual(await npmWrites(fixture.npmLog), []);
    assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
    await assert.rejects(access(fixture.marketplace), { code: 'ENOENT' });
    assert.doesNotMatch(await readFile(fixture.hostLog, 'utf8'), /^plugin (?:marketplace )?add\b/m);
  });
}

test('npm 成功退出但回读版本不符时报告实际版本和更新失败', async (t) => {
  const fixture = await setupUpgrade(t, { newVersion: '0.4.0' });
  await assert.rejects(runCommand(fixture), {
    code: 1,
    stderr: /(?=.*installed version)(?=.*CLI version: 0\.4\.0)/is,
  });
  assert.equal(await installedVersion(fixture.packageDirectory), '0.4.0');
  assert.equal(await readFile(fixture.config, 'utf8'), fixture.originalConfig);
  await assert.rejects(access(fixture.target), { code: 'ENOENT' });
});

test('升级从已确认的 CLI 与 Codex 版本开始，并用新版入口同步插件', async (t) => {
  const fixture = await setupUpgrade(t);
  await runCommand(fixture, ['install', '--client', 'codex', '--yes']);
  await appendFile(
    join(fixture.candidate, 'content', 'guidance', 'verification.md'),
    '\n升级包特有的验证规则。\n',
  );
  const { stdout, stderr } = await runCommand(fixture);
  assert.match(stdout, /CLI version: 0\.2\.0[\s\S]*Target version: 0\.3\.0/);
  assert.match(stdout, /Manual edits and extra files/);
  assert.match(
    stdout,
    /CLI version: 0\.3\.0[\s\S]*Installed version: 0\.3\.0[\s\S]*Codex plugin version: 0\.3\.0/,
  );
  assert.match(stdout, /Reload Codex|reload Codex/);
  assert.equal(stderr, '');
  assert.equal(await readFile(fixture.newEntryLog, 'utf8'), 'started\n');
  assert.match(
    await readFile(join(fixture.target, 'references', 'guidance', 'verification.md'), 'utf8'),
    /升级包特有的验证规则/,
  );
});

test('已有插件目标归属不明时阻止 npm 更新并保留目标', async (t) => {
  const fixture = await setupUpgrade(t);
  const note = join(fixture.target, 'notes.txt');
  await mkdir(fixture.target, { recursive: true });
  await writeFile(note, '用户文件');
  await assert.rejects(runCommand(fixture), { code: 1, stderr: /TARGET_UNOWNED/ });
  assert.equal(await installedVersion(fixture.packageDirectory), '0.2.0');
  assert.deepEqual(await npmWrites(fixture.npmLog), []);
  assert.equal(await readFile(note, 'utf8'), '用户文件');
});

test('npm 更新期间插件目标被替换时停止同步并报告新版 CLI', async (t) => {
  const fixture = await setupUpgrade(t, { replacePluginDuringUpdate: true });
  await runCommand(fixture, ['install', '--client', 'codex', '--yes']);
  const config = await readFile(fixture.config, 'utf8');
  await assert.rejects(runCommand(fixture), {
    code: 1,
    stderr: /(?=.*CLI version: 0\.3\.0)(?=.*(?:TARGET_UNOWNED|UPGRADE_PREVIEW_CHANGED))/s,
  });
  assert.equal(await installedVersion(fixture.packageDirectory), '0.3.0');
  assert.equal(await readFile(join(fixture.target, 'notes.txt'), 'utf8'), '保留新目标');
  assert.equal(await readFile(fixture.config, 'utf8'), config);
});

test('已安装的 Codex 插件高于目标版本时跳过整个升级', async (t) => {
  const fixture = await setupUpgrade(t);
  await runCommand({ ...fixture, entry: join(fixture.candidate, 'dist', 'index.js') }, [
    'install',
    '--client',
    'codex',
    '--yes',
  ]);
  for (const file of ['.codex-plugin/plugin.json', '.praxis-install.json']) {
    const path = join(fixture.target, file);
    const baseline = JSON.parse(await readFile(path, 'utf8'));
    await writeFile(path, JSON.stringify({ ...baseline, version: '0.4.0' }));
  }
  const { stdout } = await runCommand(fixture);
  assert.match(stdout, /Downgrade skipped/);
  assert.equal(await installedVersion(fixture.packageDirectory), '0.2.0');
  assert.deepEqual(await npmWrites(fixture.npmLog), []);
});

test('新版生成失败时保留旧产物，重试只同步插件', async (t) => {
  const fixture = await setupUpgrade(t);
  await runCommand(fixture, ['install', '--client', 'codex', '--yes']);
  const installedResource = join(fixture.target, 'references', 'guidance', 'verification.md');
  const record = join(fixture.target, '.praxis-install.json');
  const previousRecord = await readFile(record, 'utf8');
  const packageResource = join(fixture.packageDirectory, 'content', 'guidance', 'verification.md');
  const resource = await readFile(
    join(fixture.candidate, 'content', 'guidance', 'verification.md'),
    'utf8',
  );
  await configureHost(fixture.config, {
    removeResource: packageResource,
    removeAfter: fixture.newEntryLog,
  });

  await assert.rejects(runCommand(fixture), {
    code: 1,
    stderr:
      /^(?=.*Failed step: generate)(?=.*Previous files preserved)(?=.*CLI version: 0\.3\.0)(?=.*Installed version: 0\.2\.0)(?=.*praxis upgrade --client codex)/is,
  });
  assert.equal(await installedVersion(fixture.packageDirectory), '0.3.0');
  assert.equal(await readFile(record, 'utf8'), previousRecord);
  assert.ok((await stat(installedResource)).isFile());

  await writeFile(packageResource, resource);
  const { stdout } = await runCommand(fixture);
  assert.match(stdout, /Installed version: 0\.3\.0[\s\S]*Codex plugin version: 0\.3\.0/);
  assert.equal((await npmWrites(fixture.npmLog)).length, 1);
  assert.equal(JSON.parse(await readFile(record, 'utf8')).status, 'attached');
});

test('Codex 拒绝刷新时报告本地待接入，重试保留已发布的新版资源', async (t) => {
  const fixture = await setupUpgrade(t);
  await runCommand(fixture, ['install', '--client', 'codex', '--yes']);
  await configureHost(fixture.config, { rejectPluginAdd: true });
  await assert.rejects(runCommand(fixture), {
    code: 1,
    stderr:
      /^(?=.*CLI version: 0\.3\.0)(?=.*Installed version: 0\.3\.0)(?=.*Codex plugin version: 0\.2\.0)(?=.*Published files awaiting attachment)/s,
  });
  const record = join(fixture.target, '.praxis-install.json');
  assert.equal(JSON.parse(await readFile(record, 'utf8')).status, 'pending');
  const file = join(fixture.target, 'references', 'guidance', 'verification.md');
  const before = await stat(file);
  const previousWrites = (await hostWrites(fixture.hostLog)).length;

  await configureHost(fixture.config, { rejectPluginAdd: false });
  const { stdout } = await runCommand(fixture);
  assert.match(stdout, /Retry Codex attachment only/);
  assert.match(stdout, /Codex plugin version: 0\.3\.0/);
  const after = await stat(file);
  assert.deepEqual([after.ino, after.mtimeMs], [before.ino, before.mtimeMs]);
  assert.equal((await npmWrites(fixture.npmLog)).length, 1);
  assert.equal(JSON.parse(await readFile(record, 'utf8')).status, 'attached');
  assert.deepEqual((await hostWrites(fixture.hostLog)).slice(previousWrites), [
    'plugin add praxis@praxis',
  ]);
});

test('同版本缺件只修复插件，修复后的再次运行不写入', async (t) => {
  const fixture = await setupUpgrade(t, { oldVersion: '0.3.0' });
  await runCommand(fixture, ['install', '--client', 'codex', '--yes']);
  const file = join(fixture.target, 'references', 'guidance', 'verification.md');
  await rm(file);
  const repaired = await runCommand(fixture);
  assert.match(repaired.stdout, /Repair missing files/);
  assert.ok((await stat(file)).isFile());
  const record = join(fixture.target, '.praxis-install.json');
  const before = await stat(record);
  const writes = await hostWrites(fixture.hostLog);

  const repeated = await runCommand(fixture);
  assert.match(repeated.stdout, /No changes needed/);
  const after = await stat(record);
  assert.deepEqual([after.ino, after.mtimeMs], [before.ino, before.mtimeMs]);
  assert.deepEqual(await npmWrites(fixture.npmLog), []);
  assert.deepEqual(await hostWrites(fixture.hostLog), writes);
});

test('Codex 返回成功但仍报告旧版本时保留待接入状态', async (t) => {
  const fixture = await setupUpgrade(t);
  await runCommand(fixture, ['install', '--client', 'codex', '--yes']);
  await configureHost(fixture.config, { deferPluginAdd: true });
  await assert.rejects(runCommand(fixture), {
    code: 1,
    stderr: /Published files awaiting attachment/,
  });
  const record = join(fixture.target, '.praxis-install.json');
  assert.equal(JSON.parse(await readFile(record, 'utf8')).status, 'pending');
  await configureHost(fixture.config, { deferPluginAdd: false });
  const { stdout } = await runCommand(fixture);
  assert.match(stdout, /Retry Codex attachment only[\s\S]*Codex plugin version: 0\.3\.0/);
  assert.equal((await npmWrites(fixture.npmLog)).length, 1);
});

async function configureHost(path: string, changes: Record<string, string | boolean>) {
  const state = JSON.parse(await readFile(path, 'utf8'));
  await writeFile(path, JSON.stringify({ ...state, ...changes }));
}

async function hostWrites(path: string): Promise<string[]> {
  return (await readFile(path, 'utf8'))
    .trim()
    .split('\n')
    .filter(
      (call) =>
        !call.includes(' list ') &&
        !call.endsWith(' --help') &&
        call !== 'app-server --listen stdio://',
    );
}

for (const continuation of [
  ['en', '0.3.0', '{}'],
  ['en', '0.3.0', '{}', 'unknown'],
]) {
  test(`续跑缺少或使用未知目标时提示显式重试且不访问宿主（${continuation.length} 参数）`, async (t) => {
    const fixture = await setupUpgrade(t, { oldVersion: '0.3.0' });
    await assert.rejects(runCommand(fixture, ['--continue-upgrade', ...continuation]), {
      code: 1,
      stderr: /^(?=.*praxis upgrade --client codex)(?!.*claude-code)/s,
    });
    await assert.rejects(access(fixture.hostLog), { code: 'ENOENT' });
    await assert.rejects(access(fixture.npmLog), { code: 'ENOENT' });
    assert.equal(await installedVersion(fixture.packageDirectory), '0.3.0');
  });
}

for (const client of ['codex', 'claude-code'] as const) {
  test(`新版入口接受显式 ${client} 目标续跑，且确认仅绑定该目标`, async (t) => {
    const fixture = await setupUpgrade(t, { oldVersion: '0.3.0' });
    const approval = JSON.stringify({
      client,
      targetVersion: '0.3.0',
      targetDirectory: client === 'codex' ? fixture.target : fixture.claudeTarget,
      version: null,
      publication: 'absent',
      host: { state: 'unregistered' },
    });
    const { stdout } = await runCommand(fixture, [
      '--continue-upgrade',
      'en',
      '0.3.0',
      approval,
      client,
    ]);
    assert.match(stdout, /CLI version: 0\.3\.0/);
    assert.match(stdout, /No (Codex|Claude Code) plugin to synchronize/);
    await assert.rejects(access(fixture.target), { code: 'ENOENT' });
    await assert.rejects(access(fixture.npmLog), { code: 'ENOENT' });
    await assert.rejects(
      runCommand(fixture, [
        '--continue-upgrade',
        'en',
        '0.3.0',
        approval,
        client === 'codex' ? 'claude-code' : 'codex',
      ]),
      { code: 1, stderr: /INSTALL_PREVIEW_CHANGED/ },
    );
  });
}

for (const client of ['codex', 'claude-code'] as const) {
  test(`双端共存时升级 ${client} 仅同步所选插件及宿主`, async (t) => {
    const fixture = await setupUpgrade(t);
    for (const installed of ['codex', 'claude-code']) {
      await runCommand(fixture, ['install', '--client', installed, '--yes']);
    }
    const unselected = client === 'codex' ? fixture.claudeTarget : fixture.target;
    const unselectedConfig = client === 'codex' ? fixture.claudeConfig : fixture.config;
    const unselectedLog = client === 'codex' ? fixture.claudeHostLog : fixture.hostLog;
    const selected = client === 'codex' ? fixture.target : fixture.claudeTarget;
    const skills = join(selected, 'skills');
    await rm(skills, { recursive: true });
    for (const name of [
      'debug',
      'develop',
      'investigate',
      'review',
      'setup-git',
      'setup-models',
      'setup-project',
      'verify',
    ]) {
      await mkdir(join(skills, name), { recursive: true });
      await writeFile(
        join(skills, name, 'SKILL.md'),
        `---\nname: ${name}\ndescription: Legacy entry\n---\n`,
      );
    }
    const workflows = join(selected, 'references', 'workflows');
    await mkdir(workflows);
    await writeFile(join(workflows, 'README.md'), '# Legacy workflows\n');
    const beforeTree = await snapshotTree(unselected);
    const beforeConfig = await readFile(unselectedConfig, 'utf8');
    const beforeLog = await readFile(unselectedLog, 'utf8');
    const { stdout } = await runCommand(fixture, ['upgrade', '--client', client, '--yes']);
    assert.match(stdout, /CLI version: 0\.3\.0/);
    assert.equal(await installedVersion(fixture.packageDirectory), '0.3.0');
    assert.deepEqual((await readdir(skills)).sort(), ['source-guidance', 'source-review']);
    await assert.rejects(access(workflows), { code: 'ENOENT' });
    assert.equal(
      JSON.parse(await readFile(join(selected, '.praxis-install.json'), 'utf8')).version,
      '0.3.0',
    );
    assert.deepEqual(await snapshotTree(unselected), beforeTree);
    assert.equal(await readFile(unselectedConfig, 'utf8'), beforeConfig);
    assert.equal(await readFile(unselectedLog, 'utf8'), beforeLog);
    assert.equal(await readFile(fixture.newEntryLog, 'utf8'), 'started\n');
  });
}

test('Claude 未安装时仅升级共享 CLI 并保留已有 Codex', async (t) => {
  const fixture = await setupUpgrade(t);
  await runCommand(fixture, ['install', '--client', 'codex', '--yes']);
  const beforeConfig = await readFile(fixture.config, 'utf8');
  const record = join(fixture.target, '.praxis-install.json');
  const beforeRecord = await readFile(record, 'utf8');
  const { stdout } = await runCommand(fixture, ['upgrade', '--client', 'claude-code', '--yes']);
  assert.match(stdout, /No Claude Code plugin to synchronize/);
  assert.equal(await installedVersion(fixture.packageDirectory), '0.3.0');
  await assert.rejects(access(fixture.claudeTarget), { code: 'ENOENT' });
  assert.equal(await readFile(fixture.config, 'utf8'), beforeConfig);
  assert.equal(await readFile(record, 'utf8'), beforeRecord);
});

test('共享 CLI 已更新但 Claude 同步失败时定向重试仅接入待发布资源', async (t) => {
  const fixture = await setupUpgrade(t);
  for (const client of ['codex', 'claude-code']) {
    await runCommand(fixture, ['install', '--client', client, '--yes']);
  }
  const beforeCodex = await readFile(fixture.config, 'utf8');
  const beforeCodexTree = await snapshotTree(fixture.target);
  await configureHost(fixture.claudeConfig, { rejectPluginUpdate: true });
  const command = ['upgrade', '--client', 'claude-code', '--yes'];
  await assert.rejects(runCommand(fixture, command), {
    code: 1,
    stderr:
      /^(?=.*CLI version: 0\.3\.0)(?=.*Claude Code plugin version: 0\.2\.0)(?=.*Published files awaiting attachment)(?=.*praxis upgrade --client claude-code)/s,
  });
  const record = join(fixture.claudeTarget, '.praxis-install.json');
  assert.equal(JSON.parse(await readFile(record, 'utf8')).status, 'pending');
  const resource = join(fixture.claudeTarget, 'references/guidance/verification.md');
  const beforeResource = await stat(resource);
  await configureHost(fixture.claudeConfig, { rejectPluginUpdate: false });
  const { stdout } = await runCommand(fixture, command);
  assert.match(stdout, /Retry Claude Code attachment only/);
  assert.match(stdout, /Claude Code plugin version: 0\.3\.0/);
  assert.equal(JSON.parse(await readFile(record, 'utf8')).status, 'attached');
  const afterResource = await stat(resource);
  assert.deepEqual(
    [afterResource.ino, afterResource.mtimeMs],
    [beforeResource.ino, beforeResource.mtimeMs],
  );
  assert.equal((await npmWrites(fixture.npmLog)).length, 1);
  assert.equal(await readFile(fixture.config, 'utf8'), beforeCodex);
  assert.deepEqual(await snapshotTree(fixture.target), beforeCodexTree);
});

async function snapshotTree(directory: string): Promise<unknown[]> {
  return Promise.all(
    (await readdir(directory, { withFileTypes: true })).map(async (entry) => {
      const path = join(directory, entry.name);
      const info = await stat(path);
      return {
        name: entry.name,
        ino: info.ino,
        mtimeMs: info.mtimeMs,
        content: entry.isDirectory() ? await snapshotTree(path) : await readFile(path, 'utf8'),
      };
    }),
  );
}

for (const hostState of ['registered', 'unregistered', 'unconfirmed'] as const) {
  test(`仅为其他 scope 保留的 Claude 目录在 ${hostState} 状态下不会被升级重新接入`, async (t) => {
    const fixture = await setupUpgrade(t);
    await runCommand(fixture, ['install', '--client', 'claude-code', '--yes']);
    const record = join(fixture.claudeTarget, '.praxis-install.json');
    const installed = JSON.parse(await readFile(record, 'utf8'));
    await writeFile(record, JSON.stringify({ ...installed, status: 'retained' }));
    const config = JSON.parse(await readFile(fixture.claudeConfig, 'utf8'));
    config.installed = false;
    delete config.enabled;
    if (hostState === 'unregistered') delete config.root;
    if (hostState === 'unconfirmed') config.invalidMarketplaceList = true;
    await writeFile(fixture.claudeConfig, JSON.stringify(config));
    const beforeTree = await snapshotTree(fixture.claudeTarget);
    const beforeConfig = await readFile(fixture.claudeConfig, 'utf8');
    const beforeWrites = await hostWrites(fixture.claudeHostLog);
    const command = ['upgrade', '--client', 'claude-code', '--yes'];
    if (hostState === 'unconfirmed') {
      await assert.rejects(runCommand(fixture, command), {
        code: 1,
        stderr: /INVALID_HOST_RESPONSE/,
      });
      assert.equal(await installedVersion(fixture.packageDirectory), '0.2.0');
      assert.deepEqual(await npmWrites(fixture.npmLog), []);
    } else {
      const { stdout } = await runCommand(fixture, command);
      assert.match(stdout, /No Claude Code plugin to synchronize/);
      assert.equal(await installedVersion(fixture.packageDirectory), '0.3.0');
      assert.equal((await npmWrites(fixture.npmLog)).length, 1);
    }
    assert.deepEqual(await snapshotTree(fixture.claudeTarget), beforeTree);
    assert.equal(await readFile(fixture.claudeConfig, 'utf8'), beforeConfig);
    assert.deepEqual(await hostWrites(fixture.claudeHostLog), beforeWrites);
  });
}

for (const shared of [true, false]) {
  test(`目标缺失但 Claude marketplace 仍注册时仅允许已核实的共享来源升级 CLI（shared=${shared}）`, async (t) => {
    const fixture = await setupUpgrade(t);
    await runCommand(fixture, ['install', '--client', 'claude-code', '--yes']);
    const marketplace = join(fixture.claudeTarget, '../..');
    if (shared) {
      const path = join(marketplace, '.claude-plugin/marketplace.json');
      const manifest = JSON.parse(await readFile(path, 'utf8'));
      manifest.plugins.push({ name: 'other', source: './plugins/other' });
      await writeFile(path, JSON.stringify(manifest));
      await mkdir(join(marketplace, 'plugins/other'));
      await writeFile(join(marketplace, 'plugins/other/sentinel'), 'keep');
    }
    await rm(fixture.claudeTarget, { recursive: true });
    await configureHost(fixture.claudeConfig, { installed: false });
    const beforeTree = await snapshotTree(marketplace);
    const beforeConfig = await readFile(fixture.claudeConfig, 'utf8');
    const beforeWrites = await hostWrites(fixture.claudeHostLog);
    const command = ['upgrade', '--client', 'claude-code', '--yes'];
    if (shared) {
      const { stdout } = await runCommand(fixture, command);
      assert.match(stdout, /No Claude Code plugin to synchronize/);
      assert.equal(await installedVersion(fixture.packageDirectory), '0.3.0');
      assert.equal((await npmWrites(fixture.npmLog)).length, 1);
    } else {
      await assert.rejects(runCommand(fixture, command), {
        code: 1,
        stderr: /SOURCE_CONFLICT|TARGET_UNOWNED/,
      });
      assert.equal(await installedVersion(fixture.packageDirectory), '0.2.0');
      assert.deepEqual(await npmWrites(fixture.npmLog), []);
    }
    assert.deepEqual(await snapshotTree(marketplace), beforeTree);
    assert.equal(await readFile(fixture.claudeConfig, 'utf8'), beforeConfig);
    assert.deepEqual(await hostWrites(fixture.claudeHostLog), beforeWrites);
  });
}

for (const client of ['codex', 'claude-code'] as const) {
  test(`${client} 发行版升级和卸载保留同用户的开发版目录与记录`, async (t) => {
    const fixture = await setupUpgrade(t);
    const local = join(
      fixture.home,
      '.local/share/praxis',
      client,
      'marketplace-local/plugins/praxis',
    );
    const developmentRecord = JSON.stringify({
      client,
      targetDirectory: local,
      version: '9.0.0',
      marketplaceName: 'praxis-local',
      status: 'attached',
    });
    const localRecord = join(local, '.praxis-install.json');
    await mkdir(local, { recursive: true });
    await writeFile(localRecord, developmentRecord);
    const release = client === 'codex' ? fixture.target : fixture.claudeTarget;
    const releaseRecord = join(release, '.praxis-install.json');
    await runCommand(fixture, ['install', '--client', client, '--yes']);
    await runCommand(fixture, ['upgrade', '--client', client, '--yes']);
    const record = JSON.parse(await readFile(releaseRecord, 'utf8'));
    assert.equal(record.marketplaceName, 'praxis');
    assert.equal(record.version, '0.3.0');
    await runCommand(fixture, ['uninstall', '--client', client, '--yes']);
    await assert.rejects(access(release), { code: 'ENOENT' });
    assert.equal(await readFile(localRecord, 'utf8'), developmentRecord);
  });

  test(`${client} 发行版不会接管 0.7.2 的旧来源安装记录`, async (t) => {
    const fixture = await setupUpgrade(t);
    await runCommand(fixture, ['install', '--client', client, '--yes']);
    const release = client === 'codex' ? fixture.target : fixture.claudeTarget;
    const file = join(release, '.praxis-install.json');
    const record = JSON.parse(await readFile(file, 'utf8'));
    const legacy = JSON.stringify({ ...record, marketplaceName: 'praxis-local', version: '0.7.2' });
    await writeFile(file, legacy);
    for (const action of ['install', 'upgrade', 'uninstall']) {
      await assert.rejects(runCommand(fixture, [action, '--client', client, '--yes']), (error) => {
        assert.ok(
          error instanceof Error && 'code' in error && 'stdout' in error && 'stderr' in error,
        );
        assert.equal(error.code, 1);
        assert.match(
          String(error.stdout) + String(error.stderr),
          /target directory is not a verified Praxis installation/i,
        );
        return true;
      });
      assert.equal(await readFile(file, 'utf8'), legacy);
    }
    assert.deepEqual(await npmWrites(fixture.npmLog), []);
  });
}

test('Codex upgrade compares deployed hook definitions before requesting re-trust', async (t) => {
  const fixture = await setupUpgrade(t);
  await runCommand(fixture, ['install', '--client', 'codex', '--yes']);
  await writeFile(join(fixture.target, 'hooks', 'hooks.json'), '{}\n');
  const result = await runCommand(fixture);
  assert.match(result.stdout, /Hook definitions changed.*trust.*again/i);
  assert.match(result.stdout, /Skill files: Files present/);
  assert.match(result.stdout, /Hook trust\/policy: Unknown/);
  assert.equal(await installedVersion(fixture.packageDirectory), '0.3.0');
});
