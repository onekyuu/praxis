import assert from 'node:assert/strict';
import { access, appendFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

import { seedRoleModelFiles } from './codex-fixture.js';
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
  const assertRoleModelFilesUnchanged = await seedRoleModelFiles(fixture.home);
  await runCommand(fixture, ['install', '--client', 'codex', '--yes']);
  await appendFile(
    join(fixture.candidate, 'content', 'workflows', 'verify.md'),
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
    await readFile(join(fixture.target, 'references', 'workflows', 'verify.md'), 'utf8'),
    /升级包特有的验证规则/,
  );
  await assertRoleModelFilesUnchanged();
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
  for (const file of ['plugin.json', '.praxis-install.json']) {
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
  const installedResource = join(fixture.target, 'references', 'workflows', 'verify.md');
  const record = join(fixture.target, '.praxis-install.json');
  const previousRecord = await readFile(record, 'utf8');
  const packageResource = join(fixture.packageDirectory, 'content', 'workflows', 'verify.md');
  const resource = await readFile(
    join(fixture.candidate, 'content', 'workflows', 'verify.md'),
    'utf8',
  );
  await configureHost(fixture.config, {
    removeResource: packageResource,
    removeAfter: fixture.newEntryLog,
  });

  await assert.rejects(runCommand(fixture), {
    code: 1,
    stderr:
      /^(?=.*Failed step: generate)(?=.*Previous files preserved)(?=.*CLI version: 0\.3\.0)(?=.*Installed version: 0\.2\.0)(?=.*run praxis upgrade again)/is,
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
  const file = join(fixture.target, 'references', 'workflows', 'verify.md');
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
    'plugin add praxis@praxis-local',
  ]);
});

test('同版本缺件只修复插件，修复后的再次运行不写入', async (t) => {
  const fixture = await setupUpgrade(t, { oldVersion: '0.3.0' });
  await runCommand(fixture, ['install', '--client', 'codex', '--yes']);
  const file = join(fixture.target, 'references', 'workflows', 'verify.md');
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
    .filter((call) => !call.includes(' list ') && !call.endsWith(' --help'));
}
