import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fingerprint, scan, sha256 } from '../evaluators/source/snapshot.mjs';
import { materials } from './inputs.mjs';
import { runPosition } from './session.mjs';

const project = 'admin-web';
const fake = String.raw`#!/bin/sh
set -eu
base=$(dirname "$0")
case "$1" in
 --version) echo offline ;;
 plugin)
 if test -d "$CODEX_HOME/plugins"; then
 echo '{"installed":[{"pluginId":"praxis@praxis","enabled":true,"version":"1.0.0","marketplaceSource":{"sourceType":"local","source":"'"$base"'"}}]}'
 else echo '{"installed":[]}'; fi ;;
 mcp) echo '[]' ;;
 app-server)
 test -d "$PWD/.git"
 test -f "$CODEX_HOME/plugins/cache/praxis/praxis/1.0.0/hooks/hooks.json"
 test ! -e "$CODEX_HOME/auth.json"
 cat "$base/hook-state" ;;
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
 recipient=$$
 if test -f "$base/wrong-thread"; then recipient=other; fi
 echo '{"type":"session_meta","payload":{"id":"mock-'$recipient'"}}' >> "$log"
 if test -d "$CODEX_HOME/plugins"; then
   reading="$CODEX_HOME/plugins/cache/praxis/praxis/1.0.0/reading.jsonl"
   if test -f "$reading"; then sed "s|/fixture/.codex/|$CODEX_HOME/|g" "$reading" >> "$log"; fi
   echo '{"payload":{"type":"message","role":"developer","content":[{"type":"input_text","text":"<skills_instructions>praxis:source-guidance</skills_instructions>"}]}}' >> "$log"
   echo '{"payload":{"type":"message","role":"developer","content":[{"type":"input_text","text":"源码实现：按 /skills/source-guidance/SKILL.md 实现，交付前按 /skills/source-review/SKILL.md 审查。"}]}}' >> "$log"
 fi
 echo '{"type":"thread.started","thread_id":"mock-'$$'"}'
 prompt=$(cat)
 if test -f "$base/abort"; then
   for id in a a b; do
     echo '{"type":"token_usage_record","payload":{"response_id":"'$id'","usage":{"input_tokens":5,"cached_input_tokens":3,"output_tokens":2}}}' >> "$log"
   done
   printf '{"type":"interrup' >> "$log"
   echo partial > first.txt
   exit 1
 fi
 case "$prompt" in
 独立只读复核*)
  test -f verification.json
  test ! -d "$CODEX_HOME/plugins"
  grep -Fq "\"$PWD\" = \"read\"" "$CODEX_HOME/config.toml"
  printf '%s' "$prompt" | node "$base/verify.cjs" "$4" "$log"
  if test -f "$base/tool"; then echo '{"type":"item.completed","item":{"type":"command_execution"}}'; fi ;;
 *只读审查*)
  grep -Fq "\"$PWD\" = \"read\"" "$CODEX_HOME/config.toml"
  test -f src/app/App.tsx || test -f ledger/orders.py
  test ! -f first.txt
  if test -f src/app/App.tsx && test -f "$base/findings"; then cat "$base/findings" > "$4"; else echo '[]' > "$4"; fi
  if test -f "$base/write"; then echo changed > first.txt; fi
  if test -f "$base/index"; then git rm --cached -q index.html; fi
  if test -f "$base/event"; then echo '{"type":"item.completed","item":{"type":"file_change"}}'; fi ;;
 *)
  grep -Fq "\"$PWD\" = \"write\"" "$CODEX_HOME/config.toml"
  test ! -f src/app/App.tsx
  if test -f "$base/drop-lock"; then rm package-lock.json; fi
  echo done > "$4"
  echo first > first.txt ;;
 esac
 echo '{"type":"turn.completed","usage":{"input_tokens":22,"cached_input_tokens":3,"output_tokens":8}}' ;;
 *) exit 1 ;;
esac
`;

export function readingFixture(root) {
  const plugin = '/fixture/.codex/plugins/cache/praxis/praxis/1.0.0';
  const path = 'references/guidance/design.md';
  const heading = '### F08';
  const body = '完整正文';
  const marker = '> 正文 SHA-256：\x60' + sha256(body) + '\x60\n\n';
  const plain = heading + '\n\n' + body;
  const marked = heading + '\n\n' + marker + body;
  const vocabulary = join(root, 'vocab');
  fs.writeFileSync(vocabulary, '');
  // 模拟外部分词器以固定值检查实际交付的两份输入，不测量或依赖本机词表。
  fs.writeFileSync(
    join(root, 'python3'),
    `#!${process.execPath}
    const fs = require('node:fs');
    const texts = JSON.parse(fs.readFileSync(0));
    if (texts[0] === 'test') console.log('[1]');
    else {
      fs.writeFileSync(__dirname + '/counted', JSON.stringify(texts));
      console.log('[105, 69, 102, 65]');
    }
  `,
    { mode: 0o700 },
  );
  function receipt(output, file = path) {
    const rows = [
      {
        type: 'function_call',
        name: 'exec_command',
        arguments: JSON.stringify({ cmd: 'cat ' + plugin + '/' + file }),
      },
      { type: 'function_call_output', output: 'Process exited with code 0\nOutput:\n' + output },
    ].map((payload) =>
      JSON.stringify({ type: 'response_item', payload: { ...payload, call_id: 'a' } }),
    );
    return rows.join('\n') + '\n';
  }
  return {
    plugin,
    path,
    heading,
    body,
    marked,
    plain,
    receipt,
    measurement: { kind: 'guidance-digest', vocabulary },
  };
}

export function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), 'offline-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const client = join(root, 'client');
  const agent = join(root, 'codex');
  const plugin = join(client, 'plugins/cache/praxis/praxis/1.0.0');
  fs.mkdirSync(plugin, { recursive: true });
  fs.writeFileSync(join(plugin, 'sample.md'), '固定包');
  fs.mkdirSync(join(plugin, 'hooks'));
  fs.copyFileSync(
    new URL('../../content/hosts/codex/hooks.json', import.meta.url),
    join(plugin, 'hooks/hooks.json'),
  );
  const originalPath = process.env.PATH;
  process.env.PATH = root + ':' + originalPath;
  t.after(() => {
    process.env.PATH = originalPath;
  });
  fs.writeFileSync(join(root, 'praxis'), '', { mode: 0o700 });
  fs.mkdirSync(join(root, 'hosts'));
  fs.writeFileSync(
    join(root, 'hosts/codex-hook-status.js'),
    `import { execFileSync } from 'node:child_process';
     export function readCodexHookState(plugin) {
       if (!plugin.startsWith(process.env.CODEX_HOME + '/plugins/')) throw Error('wrong client');
       return execFileSync('codex', ['app-server'], {encoding:'utf8'}).trim();
     }`,
  );
  fs.writeFileSync(join(root, 'hook-state'), 'available');
  fs.writeFileSync(join(client, 'auth.json'), '{}');
  fs.writeFileSync(
    join(client, 'config.toml'),
    '[hooks.state."praxis@praxis:hooks/hooks.json:user_prompt_submit:0:0"]\ntrusted_hash = "sha256:' +
      'a'.repeat(64) +
      '"\n',
  );
  fs.writeFileSync(agent, fake, { mode: 0o700 });
  fs.writeFileSync(
    join(root, 'verify.cjs'),
    `
    const fs = require('node:fs');
    const prompt = fs.readFileSync(0, 'utf8');
    const packet = JSON.parse(fs.readFileSync('verification.json', 'utf8'));
    let text = fs.existsSync(__dirname + '/truncate') ? prompt.slice(0,80) : prompt;
    if (fs.existsSync(__dirname + '/packet-only')) text = fs.readFileSync('verification.json', 'utf8');
    const message = { type: 'response_item', payload: { type: 'message', role: 'user', content: text } };
    fs.appendFileSync(process.argv[3], JSON.stringify(message) + '\\n');
    let answer = packet.answer
      ? packet.answer.map((_, i) => i + '|unknown|R1|-|原因|前提|影响|反证|-|-')
      : packet.tasks.map(t => t.id + '|UNKNOWN|NONE|-|-|原因|影响|反证');
    if (fs.existsSync(__dirname + '/duplicate')) answer[1] = answer[0];
    fs.writeFileSync(process.argv[2], answer.join('\\n') || '[]');
  `,
  );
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
  return { root, run, product, settings, plugin, agent, client };
}
