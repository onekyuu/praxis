import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import {
  access,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const ENTRY = fileURLToPath(new URL('../../src/index.js', import.meta.url));
const execFileAsync = promisify(execFile);
const TERMINAL_INPUT =
  'data:text/javascript,Object.defineProperty(process.stdin,"isTTY",{value:true});Object.defineProperty(process.stdout,"isTTY",{value:true})';

async function setupCli(t: TestContext) {
  const directory = await mkdtemp(join(tmpdir(), 'praxis-interactive-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const home = await realpath(directory);
  const bin = join(home, 'bin');
  const config = join(home, '.codex', 'config.toml');
  const originalConfig = '{"unrelated":"keep me"}\n';
  const marketplace = join(home, '.local', 'share', 'praxis', 'codex', 'marketplace');
  const target = join(marketplace, 'plugins', 'praxis');
  const hostLog = join(home, 'host-calls.log');
  await mkdir(bin);
  await mkdir(dirname(config));
  await writeFile(config, originalConfig);
  await writeFile(
    join(bin, 'codex'),
    `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(hostLog)}, args.join(' ') + '\\n');
const config = ${JSON.stringify(config)};
const state = JSON.parse(fs.readFileSync(config, 'utf8'));
if (args[1] === 'marketplace' && args[2] === 'list') {
  console.log(JSON.stringify({ marketplaces: state.root ? [{
    name: 'praxis-local', root: state.root, marketplaceSource: { sourceType: 'local', source: state.root },
  }] : [] }));
} else if (args[1] === 'marketplace' && args[2] === 'add') {
  if (state.rejectRegistration) {
    console.error('Denied by policy');
    process.exit(1);
  }
  state.root = args[3];
  fs.writeFileSync(config, JSON.stringify(state) + '\\n');
  console.log(JSON.stringify({ marketplaceName: 'praxis-local', installedRoot: state.root }));
} else if (args[1] === 'marketplace' && args[2] === 'remove') {
  delete state.root;
  fs.writeFileSync(config, JSON.stringify(state) + '\\n');
} else if (args[1] === 'add' || args[1] === 'remove') {
  state.enabled = args[1] === 'add';
  fs.writeFileSync(config, JSON.stringify(state) + '\\n');
} else {
  throw new Error('Unexpected command ' + args.join(' '));
}
`,
    { mode: 0o700 },
  );
  return { home, bin, config, originalConfig, marketplace, target, hostLog };
}

function launch(fixture: Awaited<ReturnType<typeof setupCli>>, command: string, locale: string) {
  const { home, bin } = fixture;
  const execution = execFileAsync(process.execPath, ['--import', TERMINAL_INPUT, ENTRY, command], {
    cwd: home,
    env: {
      ...process.env,
      HOME: home,
      USERPROFILE: home,
      CODEX_HOME: join(home, '.codex'),
      PATH: [bin, process.env.PATH].join(delimiter),
      LC_ALL: locale,
      NO_COLOR: '1',
    },
    timeout: 6_000,
  });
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

test('cancels at confirmation with exit code 0 and leaves the installation and host untouched', async (t) => {
  const fixture = await setupCli(t);
  const cli = launch(fixture, 'install', 'en_US.UTF-8');

  await cli.waitFor('Language');
  cli.type('\n');
  await cli.waitFor('Select a client');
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
      .filter((call) => !call.includes(' list ')),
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
  await cli.waitFor('Select a client');
  cli.type('\n');
  await cli.waitFor('Installation preview');
  await cli.waitFor('Skills: debug, develop, review');
  await cli.waitFor('README.md');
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

test('warns about local edits before removing an owned plugin', async (t) => {
  const fixture = await setupCli(t);
  const install = launch(fixture, 'install', 'en_US.UTF-8');
  await install.waitFor('Language');
  install.type('\n');
  await install.waitFor('Select a client');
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
  await cli.waitFor('选择客户端');
  cli.type('\n');
  await cli.waitFor('安装摘要');
  await cli.waitFor('确认执行安装？');
  cli.type('是\n');

  const { stdout, stderr } = await cli.execution;
  assert.match(stdout, /安装完成/);
  assert.doesNotMatch(stdout, /Installation preview|Apply this installation\?/);
  assert.equal(stderr, '');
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
  await cli.waitFor('クライアントを選択');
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
  await cli.waitFor('选择客户端');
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
