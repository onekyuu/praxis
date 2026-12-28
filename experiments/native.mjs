import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { basename, join, resolve } from 'node:path';

export function command(file, args, options = {}) {
  return execFileSync(file, args, {
    cwd: resolve(import.meta.dirname, '..'),
    encoding: 'utf8',
    timeout: 30000,
    ...options,
  }).trim();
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
    const relative = join('plugins/cache/praxis/praxis', entry.version);
    plugin = join(config, relative);
    fs.cpSync(join(client, relative), plugin, { recursive: true });
    const trust = fs
      .readFileSync(join(client, 'config.toml'), 'utf8')
      .match(
        /^\[hooks\.state\."praxis@praxis:hooks\/hooks\.json:user_prompt_submit:0:0"\]\r?\n(?:trusted_(?:content_)?hash = "sha256:[a-f0-9]{64}"\r?\n?){1,2}/m,
      );
    assert(trust, 'Review and trust the installed Praxis hook in Codex.');
    extra = `[plugins."praxis@praxis"]
enabled = true
[marketplaces.praxis]
source_type = "local"
source = ${quote(entry.marketplaceSource.source)}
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

// 只复制交付文件，拒绝指向项目外的链接和 Git 历史。
export function saveSource(work, target) {
  fs.cpSync(work, target, {
    recursive: true,
    filter(path) {
      if (basename(path) === '.git') return false;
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
  let result;
  const started = Date.now();
  fs.symlinkSync(login, auth);
  try {
    result = spawnSync(
      '/usr/bin/timeout',
      ['-k', '5', String(seconds), agent, 'exec', '--json', '--output-last-message', answer, '-'],
      {
        cwd: options.cwd,
        env: options.env,
        input: prompt,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
      },
    );
  } finally {
    fs.unlinkSync(auth);
  }
  result.elapsedSeconds = (Date.now() - started) / 1000;
  fs.writeFileSync(join(out, 'events.jsonl'), result.stdout ?? '');
  fs.writeFileSync(join(out, 'stderr'), result.stderr ?? '');
  return result;
}
