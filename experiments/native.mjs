import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

// 先拒绝档案内的显式路径，再检查目录别名。整树计量也不能从档案的父目录开始。
export function independentInput(file, { recursive = false } = {}) {
  assert(typeof file === 'string' && isAbsolute(file), '实验输入须为绝对路径');
  const runs = resolve(import.meta.dirname, 'runs') + sep;
  function check(name) {
    const prefix = name.endsWith(sep) ? name : name + sep;
    assert(
      !prefix.startsWith(runs) && !(recursive && runs.startsWith(prefix)),
      '外部输入不得使用实验档案目录',
    );
  }
  check(resolve(file));
  const real = fs.realpathSync.native(file);
  check(real);
  return real;
}

export function command(file, args, options = {}) {
  return execFileSync(file, args, {
    cwd: resolve(import.meta.dirname, '..'),
    encoding: 'utf8',
    timeout: 30000,
    ...options,
  }).trim();
}

// 源码构建查找 praxis-local，实验使用发行版的 praxis 市场。
export function verifyPraxisHook(agent, options, plugin, out) {
  const installed = fs.realpathSync(command('/usr/bin/which', ['praxis']));
  const helper = pathToFileURL(join(dirname(installed), 'hosts/codex-hook-status.js')).href;
  const state = command(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `const { readCodexHookState } = await import(process.argv[1]);
       console.log(await readCodexHookState(process.argv[2]));`,
      helper,
      plugin,
    ],
    { cwd: options.cwd, env: { ...options.env, PATH: dirname(agent) + ':' + options.env.PATH } },
  );
  fs.writeFileSync(join(out, 'hook-state.json'), JSON.stringify({ state }));
  assert.equal(state, 'available', 'Praxis Hook 不可用，发题已阻止。当前状态 ' + state);
}

export function configure({
  work,
  home,
  praxis,
  readonly,
  tools,
  agent,
  root,
  login,
  model,
  effort,
  client,
  modules,
}) {
  assert.equal(typeof readonly, 'boolean');
  const config = join(home, '.codex');
  fs.mkdirSync(config);
  const path = tools + ':/usr/bin:/bin:/usr/sbin:/sbin';
  const env = { HOME: home, CODEX_HOME: config, LANG: 'en_US.UTF-8', PATH: path, SHELL: '/bin/sh' };
  const quote = JSON.stringify;
  let extra = '';
  let plugin;
  if (praxis) {
    const installed = JSON.parse(
      command(agent, ['plugin', 'list', '-m', 'praxis', '--json'], {
        cwd: root,
        env: { ...process.env, CODEX_HOME: client },
      }),
    );
    const entry = installed.installed.find((p) => p.pluginId === 'praxis@praxis' && p.enabled);
    assert(
      entry?.marketplaceSource.sourceType === 'local',
      'Install and enable the local Praxis plugin first.',
    );
    assert.match(entry.version, /^\d+\.\d+\.\d+[\w.+-]*$/);
    const market = independentInput(entry.marketplaceSource.source);
    const relative = join('plugins/cache/praxis/praxis', entry.version);
    plugin = join(config, relative);
    fs.cpSync(independentInput(join(client, relative), { recursive: true }), plugin, {
      recursive: true,
    });
    const trust = fs
      .readFileSync(independentInput(join(client, 'config.toml')), 'utf8')
      .match(
        /^\[hooks\.state\."praxis@praxis:hooks\/hooks\.json:user_prompt_submit:0:0"\]\r?\n(?:trusted_(?:content_)?hash = "sha256:[a-f0-9]{64}"\r?\n?){1,2}/m,
      );
    assert(trust, 'Review and trust the installed Praxis hook in Codex.');
    extra = `[plugins."praxis@praxis"]
enabled = true
[marketplaces.praxis]
source_type = "local"
source = ${quote(market)}
${trust[0]}`;
  }
  fs.writeFileSync(
    join(config, 'config.toml'),
    `model = ${quote(model)}
model_reasoning_effort = ${quote(effort)}
approval_policy = "never"
default_permissions = "pilot"
web_search = "disabled"
project_doc_max_bytes = 0
[permissions.pilot.filesystem]
":minimal" = "read"
${quote(work)} = "${readonly ? 'read' : 'write'}"
${quote(tools)} = "read"
${modules ? quote(modules) + ' = "read"' : ''}
${quote(agent)} = "read"
${quote(root)} = "deny"
${quote(login)} = "deny"
${quote(join(config, 'auth.json'))} = "deny"
"/System/Library/OpenSSL/openssl.cnf" = "read"
${plugin ? quote(plugin) + ' = "read"' : ''}
[permissions.pilot.network]
enabled = false
[features]
apps = false
hooks = true
plugins = true
memories = false
shell_snapshot = false
[agents]
enabled = false
[projects.${quote(work)}]
trust_level = "trusted"
[shell_environment_policy]
inherit = "none"
[shell_environment_policy.set]
PATH = ${quote(path)}
HOME = ${quote(home)}
LANG = "en_US.UTF-8"
${extra}`,
  );
  return { cwd: work, env };
}

export function initializeGit(work, home) {
  const git = (...args) =>
    command('git', args, {
      cwd: work,
      env: { HOME: home, PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1' },
    });
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git(
    '-c',
    'user.name=Project',
    '-c',
    'user.email=project@example.invalid',
    'commit',
    '-qm',
    'Initial project',
  );
  assert.equal(git('rev-list', '--count', 'HEAD'), '1');
  assert.equal(git('remote'), '');
  return git('rev-parse', 'HEAD^{tree}');
}

// 在实际工具权限下检查拒绝结果。文件不存在不能证明隔离。
export function probe(readonly, entry, ...denied) {
  const fs = require('node:fs');
  const assert = require('node:assert/strict');
  fs.readFileSync(entry);
  for (const file of denied) {
    assert.throws(() => fs.openSync(file, 'r'), { code: /^(EPERM|EACCES)$/ }, file);
  }
  const write = () => fs.writeFileSync('.check', '', { flag: 'wx' });
  if (readonly) assert.throws(write, { code: /^(EPERM|EACCES)$/ });
  else {
    write();
    fs.unlinkSync('.check');
  }
  require('node:net')
    .createServer()
    .on('error', (error) => {
      assert.match(error.code, /^(EPERM|EACCES)$/);
      console.log('isolated');
    })
    .listen(0, '127.0.0.1', () => process.exit(1));
}

export function isSourcePath(path) {
  return basename(path) !== '.git';
}

// 只复制交付文件，拒绝指向项目外的链接和 Git 历史。
export function saveSource(work, target) {
  fs.cpSync(work, target, {
    recursive: true,
    filter(path) {
      if (!isSourcePath(path)) return false;
      const stat = fs.lstatSync(path);
      assert(
        stat.isFile() || stat.isDirectory(),
        'The submission contains a symlink or special file. Review it manually.',
      );
      return true;
    },
  });
}

export function invoke({ agent, login, options, out, prompt, seconds }) {
  assert(Number.isSafeInteger(seconds) && seconds > 0, 'Invalid session timeout.');
  const auth = join(options.env.CODEX_HOME, 'auth.json');
  const answer = join(out, 'answer.txt');
  const stdout = join(out, 'events.jsonl');
  const stderr = join(out, 'stderr');
  const descriptors = [];
  let result;
  const started = Date.now();
  try {
    // 原生进程直写现场。工作进程被终止后仍有串流记录及原生进程号可对账。
    for (const file of [stdout, stderr]) descriptors.push(fs.openSync(file, 'wx', 0o600));
    assert(!fs.lstatSync(auth, { throwIfNoEntry: false }), '临时登录位置已占用');
    try {
      result = spawnSync(
        '/usr/bin/timeout',
        [
          '-k',
          '5',
          String(seconds),
          '/bin/sh',
          '-c',
          'set -Ce; echo "$$" > "$1"; /bin/ln -s "$2" "$3"; shift 3; exec "$@"',
          'session',
          join(out, 'native.pid'),
          login,
          auth,
          agent,
          'exec',
          '--json',
          '--output-last-message',
          answer,
          '-',
        ],
        {
          cwd: options.cwd,
          env: options.env,
          input: prompt,
          encoding: 'utf8',
          stdio: ['pipe', ...descriptors],
        },
      );
      result.elapsedSeconds = (Date.now() - started) / 1000;
      fs.writeFileSync(
        join(out, 'exit.json'),
        JSON.stringify({ status: result.status, seconds: result.elapsedSeconds }),
        { flag: 'wx' },
      );
    } finally {
      if (fs.lstatSync(auth, { throwIfNoEntry: false })) {
        assert.equal(fs.readlinkSync(auth), login, '临时登录链接归属变化');
        fs.unlinkSync(auth);
      }
    }
  } finally {
    for (const fd of descriptors) fs.closeSync(fd);
  }
  result.stdout = fs.readFileSync(stdout, 'utf8');
  result.stderr = fs.readFileSync(stderr, 'utf8');
  return result;
}
