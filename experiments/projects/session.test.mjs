import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fingerprint, scan, sha256 } from '../evaluators/source/snapshot.mjs';
import { materials } from './inputs.mjs';
import { runPosition, verifyPosition, verifySessionLog } from './session.mjs';

const project = 'admin-web';
const fake = String.raw`#!/bin/sh
set -eu
base=$(dirname "$0")
case "$1" in
 --version) echo offline ;;
 plugin)
 if test -d "$CODEX_HOME/plugins"; then
 echo '{"installed":[{"pluginId":"praxis@praxis","enabled":true,"version":"1.0.0","marketplaceSource":{"sourceType":"local","source":"/tmp/test"}}]}'
 else echo '{"installed":[]}'; fi ;;
 mcp) echo '[]' ;;
 sandbox)
 grep -q 'approval_policy = "never"' "$CODEX_HOME/config.toml"
 grep -q 'enabled = false' "$CODEX_HOME/config.toml"
 if test -f "$base/alter"; then echo 'bad=true' >> "$CODEX_HOME/config.toml"; fi
 echo isolated ;;
 exec)
 test -L "$CODEX_HOME/auth.json"
 test "$(git rev-list --count HEAD)" = 1
 test -z "$(git remote)"
 test ! -f roots.json
 test ! -d review
 test ! -f check.mjs
 echo "$PWD" >> "$base/calls"
 mkdir "$CODEX_HOME/sessions"
 log="$CODEX_HOME/sessions/one.jsonl"
 echo '{"type":"turn_context","payload":{"model":"offline-model","effort":"high"}}' > "$log"
 if test -d "$CODEX_HOME/plugins"; then
   echo '{"payload":{"type":"message","role":"developer","content":[{"type":"input_text","text":"<skills_instructions>praxis:source-guidance</skills_instructions>"}]}}' >> "$log"
   echo '{"payload":{"type":"message","role":"developer","content":[{"type":"input_text","text":"源码实现：按 /skills/source-guidance/SKILL.md 实现，交付前按 /skills/source-review/SKILL.md 审查。"}]}}' >> "$log"
 fi
 echo '{"type":"thread.started","thread_id":"mock-'$$'"}'
 case "$(cat)" in
 *只读审查*)
  grep -Fq "\"$PWD\" = \"read\"" "$CODEX_HOME/config.toml"
  test -f src/app/App.tsx
  test ! -f first.txt
  echo '[]' > "$4"
  if test -f "$base/write"; then echo changed > first.txt; fi
  if test -f "$base/index"; then git rm --cached -q index.html; fi
  if test -f "$base/event"; then echo '{"type":"item.completed","item":{"type":"file_change"}}'; fi ;;
 *)
  grep -Fq "\"$PWD\" = \"write\"" "$CODEX_HOME/config.toml"
  test ! -f src/app/App.tsx
  echo done > "$4"
  echo first > first.txt ;;
 esac
 echo '{"type":"turn.completed","usage":{"input_tokens":22,"cached_input_tokens":3,"output_tokens":8}}' ;;
 *) exit 1 ;;
esac
`;

function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'offline-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const client = join(root, 'client');
  const agent = join(root, 'codex');
  const plugin = join(client, 'plugins/cache/praxis/praxis/1.0.0');
  fs.mkdirSync(plugin, { recursive: true });
  fs.writeFileSync(join(plugin, 'sample.md'), '固定包');
  fs.writeFileSync(join(client, 'auth.json'), '{}');
  fs.writeFileSync(
    join(client, 'config.toml'),
    '[hooks.state."praxis@praxis:hooks/hooks.json:user_prompt_submit:0:0"]\ntrusted_hash = "sha256:' +
      'a'.repeat(64) +
      '"\n',
  );
  fs.writeFileSync(agent, fake, { mode: 0o700 });
  const settings = {
    model: 'offline-model',
    effort: 'high',
    client: 'offline',
    binary: sha256(fake),
    node: sha256(fs.readFileSync(process.execPath)),
    timeout: 15,
    inputs: { [project]: fingerprint(materials(project).frozen) },
  };
  const product = { version: '1.0.0', digest: scan(plugin).digest };
  function run(name, direction, group, extra = {}) {
    const out = join(root, name);
    const slot = { project, direction, group, repeat: 1 };
    try {
      return runPosition({
        slot,
        agent,
        client,
        out,
        settings,
        product: group === 'disabled' ? null : product,
        ...extra,
      });
    } finally {
      const error = join(out, 'error.txt');
      if (fs.existsSync(error)) {
        const kept = fs.readFileSync(error, 'utf8').split('\n保留现场 ')[1];
        if (kept && kept.startsWith(join(fs.realpathSync(tmpdir()), 'session-')))
          fs.rmSync(kept, { recursive: true, force: true });
      }
    }
  }
  return { root, run, product, settings };
}

test('实际提醒与技能目录分开核对，不能仅凭目录、重复提醒或其他角色放行', (t) => {
  const { root, settings } = fixture(t);
  const log = join(root, 'session.jsonl');
  const catalog = '<skills_instructions>praxis:source-guidance</skills_instructions>';
  const reminder =
    '源码实现：按 /skills/source-guidance/SKILL.md 实现，交付前按 /skills/source-review/SKILL.md 审查。';
  function check(enabled, ...texts) {
    const events = [
      { type: 'turn_context', payload: settings },
      { payload: { type: 'message', role: 'user', content: reminder } },
      ...texts.map((text) => ({
        payload: { type: 'message', role: 'developer', content: [{ type: 'input_text', text }] },
      })),
    ];
    fs.writeFileSync(log, events.map((e) => JSON.stringify(e)).join('\n'));
    verifySessionLog(log, settings, enabled);
  }
  check(true, catalog, reminder);
  check(false);
  assert.throws(() => check(true, catalog), /实际提醒/);
  assert.throws(() => check(true, reminder, reminder), /实际提醒/);
  assert.throws(() => check(true), /实际提醒/);
  assert.throws(() => check(false, reminder), /实际提醒/);
  assert.throws(() => check(false, catalog), /实际提醒/);
});

test('模拟两组独立工作区与原答，预检不发题', (t) => {
  const { root, run } = fixture(t);
  const text = (file) => fs.readFileSync(join(root, file), 'utf8');
  run('check', 'review', 'stable', { preflight: true });
  assert(!fs.existsSync(join(root, 'calls')));
  const record = run('one', 'generation', 'disabled');
  assert.equal(record.tokens, 30);
  assert.equal(record.uncachedInput, 19);
  assert.deepEqual(verifyPosition(join(root, 'one')).record, record);
  assert.equal(text('one/source/first.txt'), 'first\n');
  assert(!fs.existsSync(join(root, 'one/input/first.txt')));
  assert.throws(() => run('one', 'generation', 'disabled'), /EEXIST/);
  run('two', 'review', 'disabled');
  run('three', 'review', 'stable');
  assert.equal(new Set(text('calls').trim().split('\n')).size, 3);
  assert.equal(text('two/prompt.md'), text('three/prompt.md'));
  assert.equal(
    JSON.parse(text('two/binding.json')).tree,
    JSON.parse(text('three/binding.json')).tree,
  );
  assert.equal(text('two/answer.txt'), '[]\n');
  assert.deepEqual(scan(join(root, 'two/input')), scan(join(root, 'three/source')));
  for (const name of ['one', 'two', 'three']) {
    assert.match(text(name + '/seal.sha256'), /^[a-f0-9]{64}$/);
    assert.match(text(name + '/session.jsonl'), /turn_context/);
    assert.match(text(name + '/events.jsonl'), /turn.completed/);
  }
  fs.writeFileSync(join(root, 'two/answer.txt'), '替换原答');
  assert.throws(() => verifyPosition(join(root, 'two')), /原件变化/);
});

test('包、模型、输入或隔离配置不符时禁止发题', (t) => {
  const { root, run, product, settings } = fixture(t);
  assert.throws(
    () => run('one', 'generation', 'stable', { product: { ...product, digest: 'wrong' } }),
    /插件包摘要/,
  );
  assert.throws(() =>
    run('two', 'review', 'stable', { settings: { ...settings, model: 'bad\nconfig' } }),
  );
  assert.throws(
    () => run('three', 'review', 'stable', { settings: { ...settings, inputs: {} } }),
    /输入版本/,
  );
  fs.writeFileSync(join(root, 'alter'), '');
  assert.throws(() => run('four', 'review', 'disabled'), /配置变化/);
  assert(!fs.existsSync(join(root, 'calls')));
});

for (const [action, reason] of [
  ['write', /工作树/],
  ['index', /索引/],
  ['event', /写入事件/],
]) {
  test('只读审查拒绝 ' + action + ' 并保留现场', (t) => {
    const { root, run } = fixture(t);
    fs.writeFileSync(join(root, action), '');
    assert.throws(() => run('case', 'review', 'disabled'), reason);
    assert(fs.existsSync(join(root, 'case/events.jsonl')));
    assert(fs.existsSync(join(root, 'case/answer.txt')));
    assert(!fs.existsSync(join(root, 'case/seal.sha256')));
  });
}
