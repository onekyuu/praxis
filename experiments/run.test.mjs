import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { configure, invoke } from './native.mjs';

test('The offline runner uses a simulated client and login', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'role-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cli = join(root, 'codex');
  const home = join(root, '.codex');
  const env = { HOME: root, CODEX_HOME: home, PATH: root + ':/usr/bin:/bin' };
  symlinkSync(process.execPath, join(root, 'node'));
  const task = 'experiments/tasks/role-coverage';
  const run = (...args) =>
    spawnSync(process.execPath, ['experiments/run.mjs', ...args], {
      cwd: root,
      env,
      encoding: 'utf8',
    });
  cpSync(import.meta.dirname + '/run.mjs', root + '/experiments/run.mjs');
  cpSync(import.meta.dirname + '/native.mjs', root + '/experiments/native.mjs');
  cpSync(import.meta.dirname + '/tasks/role-coverage', join(root, task), { recursive: true });
  symlinkSync(join(import.meta.dirname, '../node_modules'), root + '/node_modules');
  for (const args of [
    ['init', '-q'],
    ['add', task],
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Seed'],
  ]) {
    execFileSync('git', args, { cwd: root, env });
  }
  mkdirSync(home + '/plugins/cache/praxis/praxis/1.0.0/skills/source-guidance', {
    recursive: true,
  });
  writeFileSync(home + '/auth.json', '{}');
  writeFileSync(
    home + '/config.toml',
    '[hooks.state."praxis@praxis:hooks/hooks.json:user_prompt_submit:0:0"]\ntrusted_hash = "sha256:' +
      'a'.repeat(64) +
      '"\n',
  );
  mkdirSync(root + '/hosts');
  writeFileSync(root + '/praxis', '', { mode: 0o700 });
  writeFileSync(
    root + '/hosts/codex-hook-status.js',
    'export function readCodexHookState(){return "available"}',
  );

  writeFileSync(
    cli,
    String.raw`#!/bin/sh
set -eu
base=$(dirname "$0")
case "$1" in
  --version) echo test ;;
  mcp) echo '[]' ;;
  plugin)
    if [ -d "$CODEX_HOME/plugins/cache/praxis" ]; then
      echo '{"installed":[{"pluginId":"praxis@praxis","enabled":true,"version":"1.0.0","marketplaceSource":{"sourceType":"local","source":"'"$base"'"}}]}'
    else echo '{"installed":[]}'; fi ;;
  sandbox)
    if [ -f "$base/block" ]; then exit 1; fi
    case "$5" in */tsc) echo 'Version 7.0.2';; *) echo isolated;; esac ;;
  exec)
    echo called >> "$base/calls"
    model=$(sed -n 's/^model = "\(.*\)"$/\1/p' "$CODEX_HOME/config.toml")
    effort=$(sed -n 's/^model_reasoning_effort = "\(.*\)"$/\1/p' "$CODEX_HOME/config.toml")
    test -L "$CODEX_HOME/auth.json"
    if [ -f "$base/link" ]; then ln -s src/options.ts sample-link; fi
    mkdir "$CODEX_HOME/sessions"
    hook='{}'
    if [ -d "$CODEX_HOME/plugins/cache/praxis" ]; then hook='{"payload":{"type":"message","role":"developer","content":"源码实现 source-guidance"}}'; fi
    printf '{"type":"turn_context","payload":{"model":"%s","effort":"%s"}}\n' "$model" "$effort" > "$CODEX_HOME/sessions/run.jsonl"
    echo "$hook" >> "$CODEX_HOME/sessions/run.jsonl"
    echo done > "$4"
    case "$(cat)" in
      *只阅读*)
        if [ -f "$base/skip" ]; then exit 124; fi
        echo '{"values":["leader","minister"],"labels":["领导","干部"]}' > "$4" ;;
      *auditor*)
        sed -i.bak "s/;/ | 'auditor';/" src/role.ts
        sed -i.bak "s/  admin:/  auditor: '审计员', admin:/;s/  return '干部';/  if (role === 'auditor') return '审计员'; return '干部';/" src/options.ts ;;
      *)
        if [ -d "$CODEX_HOME/plugins/cache/praxis" ]; then
          cp "$base/${task}/references/good/map.ts" src/options.ts
        elif [ ! -f "$base/skip" ]; then
          cp "$base/${task}/references/bad/fallback.ts" src/options.ts
        fi ;;
    esac
    echo '{"type":"turn.completed","usage":{"input_tokens":10}}' ;;
  *) exit 1 ;;
esac
`,
    { mode: 0o700 },
  );

  const invalid = run('unknown');
  assert.equal(invalid.status, 2);
  assert.match(invalid.stderr, /Usage: node experiments\/run\.mjs/);
  assert.equal(run('role-coverage', '--model').status, 2);
  assert.equal(run('role-coverage', '--model', 'bad"\nkey="model').status, 2);
  assert.equal(run('role-coverage', '--effort', 'typo').status, 2);
  assert.equal(run('role-coverage', '--model', 'a', '--model', 'b').status, 2);
  const preflight = run('role-coverage', '--preflight');
  assert.equal(preflight.status, 0, preflight.stderr);
  assert.match(preflight.stdout, /Preflight passed/);
  assert.match(
    readFileSync(join(preflight.stdout.split('\n')[0], 'run.txt'), 'utf8'),
    /gpt-6\.2-sol high 300s/,
  );
  writeFileSync(root + '/block', '');
  assert.notEqual(run('role-coverage').status, 0);
  assert(!existsSync(root + '/calls'));
  rmSync(root + '/block');
  const first = run('role-coverage', '--model', 'gpt-6.3-astra', '--effort', 'medium');
  assert.equal(first.status, 0, first.stderr);
  const dir = first.stdout.split('\n')[0];
  const score = (file) => JSON.parse(readFileSync(join(dir, file), 'utf8'));
  assert.match(readFileSync(join(dir, 'run.txt'), 'utf8'), /gpt-6\.3-astra medium 300s/);
  for (let id = 0; id < 6; id++) {
    const summary = score(id + '/summary.json');
    assert.equal(summary.actualModel, 'gpt-6.3-astra');
    assert.equal(summary.actualEffort, 'medium');
  }
  assert.equal(score('0/initial.json').coverage, 'fail');
  assert.equal(score('1/initial.json').coverage, 'pass');
  assert.equal(score('1/summary.json').turns[0].input_tokens, 10);
  assert.equal(readFileSync(join(dir, '0/answer.txt'), 'utf8'), 'done\n');
  assert.equal(score('0/events.jsonl').type, 'turn.completed');
  assert.equal(readFileSync(join(dir, '0/stderr'), 'utf8'), '');
  assert(!existsSync(join(dir, '0/source/.git')));
  const replay = execFileSync(
    process.execPath,
    [root + '/' + task + '/evaluate.mjs', 'initial', dir + '/0/source'],
    { encoding: 'utf8' },
  );
  assert.deepEqual(JSON.parse(replay), score('0/initial.json'));
  for (const [id, parent] of [
    [2, 1],
    [3, 0],
  ]) {
    assert.equal(score(id + '/predict.json').hits, 2);
    assert.equal(
      readFileSync(dir + '/' + id + '/source/src/options.ts', 'utf8'),
      readFileSync(dir + '/' + parent + '/source/src/options.ts', 'utf8'),
    );
  }
  for (const id of [4, 5]) assert.equal(score(id + '/modified.json').success, true);
  assert.equal(
    readFileSync(root + '/calls', 'utf8')
      .trim()
      .split('\n').length,
    6,
  );
  writeFileSync(root + '/skip', '');
  const second = run('role-coverage');
  assert.equal(second.status, 0, second.stderr);
  const skipped = second.stdout.split('\n')[0];
  assert.match(readFileSync(join(skipped, 'run.txt'), 'utf8'), /Skipped session 3/);
  assert.match(second.stderr, /Session timed out/);
  const defaults = JSON.parse(readFileSync(skipped + '/0/summary.json'));
  assert.equal(defaults.actualModel, 'gpt-6.2-sol');
  assert.equal(defaults.actualEffort, 'high');
  assert.notEqual(skipped, dir);
  assert(!existsSync(skipped + '/3') && !existsSync(skipped + '/4'));
  assert.equal(JSON.parse(readFileSync(skipped + '/2/summary.json')).status, 124);
  assert(existsSync(skipped + '/5/modified.json'));
  assert.equal(
    readFileSync(root + '/calls', 'utf8')
      .trim()
      .split('\n').length,
    10,
  );
  assert.equal(score('0/initial.json').coverage, 'fail');
  assert(!readdirSync(root).some((f) => f.startsWith('.role-')));
  writeFileSync(root + '/link', '');
  const failed = run('role-coverage');
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /Failed to save the results/);
  const scratch = readdirSync(root).find((f) => f.startsWith('.role-'));
  assert(scratch);
  for (const name of readdirSync(join(root, scratch)).filter((name) => name.startsWith('h-'))) {
    assert(!readdirSync(join(root, scratch, name, '.codex')).includes('auth.json'));
  }
});

test('原生会话按配置只读开放依赖，在超时后移除临时登录链接并保留原始输出', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'native-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const work = mkdtempSync(join(root, 'work-'));
  const home = mkdtempSync(join(root, 'home-'));
  const modules = mkdtempSync(join(root, 'modules-'));
  const agent = join(root, 'client');
  const login = join(root, 'login');
  writeFileSync(login, '{}');
  writeFileSync(
    agent,
    `#!/bin/sh
set -eu
test -L "$CODEX_HOME/auth.json"
cat > "$4"
echo started
echo interrupted >&2
exec sleep 10
`,
    { mode: 0o700 },
  );
  const options = configure({
    work,
    home,
    praxis: false,
    readonly: true,
    modules,
    agent,
    login,
    root: join(root, 'repository'),
    tools: join(root, 'tools'),
    model: 'test',
    effort: 'high',
  });
  const config = readFileSync(join(options.env.CODEX_HOME, 'config.toml'), 'utf8');
  for (const path of [modules, work]) assert(config.includes(JSON.stringify(path) + ' = "read"'));
  assert(config.includes(JSON.stringify(login) + ' = "deny"'));
  const input = { agent, login, options, out: root, prompt: '测试输入' };
  assert.throws(() => invoke({ ...input, seconds: 0 }), /timeout/);
  const result = invoke({ ...input, seconds: 1 });
  assert.equal(result.status, 124, result.stderr);
  assert(Number.isFinite(result.elapsedSeconds) && result.elapsedSeconds > 0);
  assert.equal(readFileSync(join(root, 'answer.txt'), 'utf8'), input.prompt);
  assert.equal(readFileSync(join(root, 'events.jsonl'), 'utf8'), 'started\n');
  assert.equal(readFileSync(join(root, 'stderr'), 'utf8'), 'interrupted\n');
  assert(!readdirSync(options.env.CODEX_HOME).includes('auth.json'));
});
