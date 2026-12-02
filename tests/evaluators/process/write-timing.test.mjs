import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadRun } from '../../../experiments/evaluators/process/logs.mjs';
import { renderProcess } from '../../../experiments/evaluators/process/process.mjs';

const body = 'First paragraph.\n\nFull C12 guidance.';
const generated = 'export function Legend() { return <ul /> }\n';
const script = `import { writeFileSync } from 'node:fs'\nwriteFileSync(new URL('./ui/Legend.jsx', import.meta.url), ${JSON.stringify(generated)})\n`;
const time = (n) => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();

async function report(t, commands, host = 'claude') {
  const dir = await mkdtemp(join(tmpdir(), 'praxis-write-timing-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const rows =
    host === 'codex'
      ? [{ timestamp: time(0), type: 'session_meta', payload: { id: 'writer' } }]
      : [];
  commands.forEach(({ name = 'Bash', args, output = '', success = true, actor = 'writer' }, i) => {
    const timestamp = time(i + 1);
    if (host === 'claude') {
      rows.push({
        timestamp,
        type: 'assistant',
        sessionId: 'writer',
        agentId: actor,
        message: {
          role: 'assistant',
          content: [{ type: 'tool_use', id: String(i), name, input: args }],
        },
      });
      rows.push({
        timestamp,
        type: 'user',
        sessionId: 'writer',
        agentId: actor,
        message: {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: String(i), content: output, is_error: !success },
          ],
        },
      });
    } else {
      rows.push({
        timestamp,
        type: 'event_msg',
        payload: {
          type: 'item_completed',
          item: {
            type: 'CommandExecution',
            id: String(i),
            command: ['/bin/zsh', '-lc', args.command],
            cwd: 'file:///trial',
            status: success ? 'completed' : 'failed',
            exit_code: success ? 0 : 1,
            aggregated_output: output,
          },
        },
      });
    }
  });
  rows.push(
    host === 'claude'
      ? {
          timestamp: time(20),
          type: 'assistant',
          sessionId: 'writer',
          message: { role: 'assistant', content: [], stop_reason: 'end_turn' },
        }
      : { timestamp: time(20), type: 'event_msg', payload: { type: 'task_complete' } },
  );
  await writeFile(join(dir, 'native.jsonl'), rows.map((row) => JSON.stringify(row)).join('\n'));
  const manifest = {
    host,
    version: 'test',
    root: 'writer',
    workspace: '/trial',
    start: time(0),
    end: time(20),
    logs: ['native.jsonl'],
    modules: ['Legend', 'App'].map((name) => ({
      path: `ui/${name}.jsx`,
      version: 'test',
      clauses: [{ id: 'C12', version: 'test', path: '/rules.md', body }],
    })),
  };
  const rendered = renderProcess(manifest, await loadRun(manifest, dir));
  return rendered.split('## ui/').slice(1);
}
const source = {
  args: {
    command:
      'ls -la; cat scaffold.mjs 2>/dev/null; find . -path ./.git -prune -o -type f -print | head -50',
  },
  output:
    'total 8\n-rw-r--r-- 1 user staff 100 Jan 1 scaffold.mjs\n' +
    script +
    './scaffold.mjs\n./ui/Legend.jsx\n',
};
const run = { args: { command: 'node scaffold.mjs && cat ui/Legend.jsx' }, output: generated };
const guidance = { args: { command: 'cat /rules.md' }, output: body };
const write = (name) => ({
  name: 'Write',
  args: { file_path: `/trial/ui/${name}.jsx`, content: 'changed' },
});

test('archived Claude shape: source-backed scaffold write precedes full C12, only for its target', async (t) => {
  const [legend, app] = await report(t, [source, run, guidance, write('Legend'), write('App')]);
  assert.match(
    legend,
    /首次成功编辑 · native.jsonl:3 → native.jsonl:4.*脚本正文.*native.jsonl:1 → native.jsonl:2/,
  );
  assert.match(legend, /正文送达 · 编辑后收到/);
  assert.doesNotMatch(legend, /写前已选|编辑前收到/);
  assert.match(app, /首次成功编辑 · native.jsonl:9 → native.jsonl:10/);
  assert.match(app, /正文送达 · 编辑前收到/);
});

test('archived Codex shape: successful quoted heredoc followed by git checks is a file write', async (t) => {
  const [legend, app] = await report(
    t,
    [
      guidance,
      {
        args: {
          command:
            "cat > ui/Legend.jsx <<'EOF'\nexport function Legend() {}\nEOF\ngit status --short && git diff --check && git diff HEAD",
        },
        output:
          'diff --git a/ui/Legend.jsx b/ui/Legend.jsx\n--- a/ui/Legend.jsx\n+++ b/ui/Legend.jsx\n@@ -1 +1 @@\n-old\n+export function Legend() {}\n',
      },
    ],
    'codex',
  );
  assert.match(legend, /首次成功编辑 · native.jsonl:3/);
  assert.match(legend, /正文送达 · 编辑前收到/);
  assert.match(app, /首次成功编辑 · 未发生/);
});

test('unknown generator before guidance and later direct write blocks a false pre-write pass', async (t) => {
  const [legend] = await report(t, [run, guidance, write('Legend')]);
  assert.match(legend, /时序待核实.*native.jsonl:1 → native.jsonl:2/);
  assert.doesNotMatch(legend, /正文送达 · 编辑前收到|写前已选/);
});

test('failed generator is never credited with a successful write', async (t) => {
  const [legend] = await report(t, [
    source,
    { ...run, success: false, output: 'Permission denied' },
    guidance,
  ]);
  assert.doesNotMatch(legend, /首次成功编辑 · native.jsonl:3/);
  assert.doesNotMatch(legend, /写前已选/);
});

test('failed heredoc and literal unrelated target do not become successful target edits', async (t) => {
  for (const entry of [
    { args: { command: "cat > ui/Legend.jsx <<'EOF'\nx\nEOF" }, success: false },
    { args: { command: "cat > ui/Other.jsx <<'EOF'\nx\nEOF" } },
  ]) {
    const [legend] = await report(t, [guidance, entry], 'codex');
    assert.match(legend, /首次成功编辑 · 未发生/);
    assert.doesNotMatch(legend, /写前已选/);
  }
});

test('literal source plus successful direct node invocation proves only its own file', async (t) => {
  const [legend, app] = await report(t, [
    source,
    { args: { command: 'node scaffold.mjs' } },
    guidance,
    write('App'),
  ]);
  assert.match(legend, /首次成功编辑 · native.jsonl:3 → native.jsonl:4/);
  assert.match(legend, /正文送达 · 编辑后收到/);
  assert.match(app, /正文送达 · 编辑前收到/);
});

test('changed or conditional source cannot support a generated write', async (t) => {
  for (const commands of [
    [{ ...source, output: script + 'if (false) {}\n' }, run],
    [
      source,
      { name: 'Write', args: { file_path: '/trial/scaffold.mjs', content: 'changed' } },
      run,
    ],
  ]) {
    const [legend] = await report(t, [...commands, guidance, write('Legend')]);
    assert.match(legend, /首次成功编辑 · 时序待核实/);
    assert.doesNotMatch(legend, /写前已选|正文送达 · 编辑前收到/);
  }
});

test('a source read in another directory is not evidence for the invoked script', async (t) => {
  const [legend] = await report(t, [
    source,
    { args: { command: 'node scaffold.mjs', cwd: '/trial/sub' } },
    guidance,
    write('Legend'),
  ]);
  assert.match(legend, /时序待核实/);
  assert.doesNotMatch(legend, /写前已选/);
});

test('unknown native Codex script keeps timing uncertain after its completion', async (t) => {
  const [legend] = await report(
    t,
    [run, guidance, { args: { command: "cat > ui/Legend.jsx <<'EOF'\nx\nEOF" } }],
    'codex',
  );
  assert.match(legend, /时序待核实.*native.jsonl:2/);
  assert.doesNotMatch(legend, /写前已选|正文送达 · 编辑前收到/);
});

test('comments, strings and conditional writes in generator source stay unproven', async (t) => {
  for (const output of [
    '/*\n' + script + '*/',
    'const text = `' + script + '`',
    script.replace('writeFileSync(new', 'if (false) writeFileSync(new'),
  ]) {
    const [legend] = await report(t, [{ ...source, output }, run, guidance, write('Legend')]);
    assert.match(legend, /时序待核实/);
    assert.doesNotMatch(legend, /脚本正文|写前已选/);
  }
});

test('concatenated source files cannot prove which script contains the write', async (t) => {
  const [legend] = await report(t, [
    { ...source, args: { command: 'cat scaffold.mjs other.mjs' }, output: script },
    run,
    guidance,
    write('Legend'),
  ]);
  assert.match(legend, /时序待核实/);
  assert.doesNotMatch(legend, /脚本正文|写前已选/);
});

test('fresh Claude shape: JSON plus script read and generated body followed by status', async (t) => {
  const mixedSource = {
    args: {
      command:
        'cat /trial/package.json /trial/scaffold.mjs; echo ---; find /trial/ui /trial/special -type f | head -50',
    },
    output: '{"private":true}\n' + script + '---\n/trial/ui/Legend.jsx\n',
  };
  const withStatus = {
    args: { command: 'node scaffold.mjs && cat ui/Legend.jsx && git status --short' },
    output: generated + ' M ui/Legend.jsx\n',
  };
  const [legend] = await report(t, [mixedSource, guidance, withStatus, write('Legend')]);
  assert.match(
    legend,
    /首次成功编辑 · native.jsonl:5 → native.jsonl:6.*脚本正文.*native.jsonl:1 → native.jsonl:2/,
  );
  assert.match(legend, /正文送达 · 编辑前收到/);
});

test('fresh Codex shape: unchained git checks need matching complete diff evidence', async (t) => {
  const command =
    "cat > ui/Legend.jsx <<'EOF'\nnew\nEOF\ngit status --short\ngit diff HEAD -- ui/Legend.jsx\ngit diff --check";
  const output =
    ' M ui/Legend.jsx\ndiff --git a/ui/Legend.jsx b/ui/Legend.jsx\n--- a/ui/Legend.jsx\n+++ b/ui/Legend.jsx\n@@ -1 +1 @@\n-old\n+new\n';
  const [legend] = await report(t, [guidance, { args: { command }, output }], 'codex');
  assert.match(legend, /首次成功编辑 · native.jsonl:3/);
  assert.match(legend, /写前已选/);
  for (const unproven of ['', 'Permission denied\n', output.replace('+new', '+different')]) {
    const [unknown] = await report(t, [guidance, { args: { command }, output: unproven }], 'codex');
    assert.match(unknown, /时序待核实/);
    assert.doesNotMatch(unknown, /写前已选/);
  }
});

test('masked redirection failure plus pre-existing matching diff stays unknown only for its target', async (t) => {
  const command =
    "cat > ui/Legend.jsx <<'EOF'\nnew\nEOF\ngit diff HEAD -- ui/Legend.jsx\ngit diff --check";
  const diff =
    'diff --git a/ui/Legend.jsx b/ui/Legend.jsx\n--- a/ui/Legend.jsx\n+++ b/ui/Legend.jsx\n@@ -1 +1 @@\n-old\n+new\n';
  for (const error of [
    'zsh:1: permission denied: ui/Legend.jsx',
    'bash: ui/Legend.jsx: No such file or directory',
  ]) {
    const [legend, app] = await report(
      t,
      [guidance, { args: { command }, output: error + '\n' + diff }],
      'codex',
    );
    assert.match(legend, /时序待核实.*native.jsonl:3/);
    assert.doesNotMatch(legend, /写前已选/);
    assert.match(app, /首次成功编辑 · 未发生/);
    assert.doesNotMatch(app, /时序待核实/);
  }
});

test('partial Read cannot establish a whole unconditional script', async (t) => {
  for (const partial of [{ offset: 2 }, { limit: 2 }]) {
    const read = {
      name: 'Read',
      args: { file_path: '/trial/scaffold.mjs', ...partial },
      output: script,
    };
    const [legend] = await report(t, [read, run, guidance, write('Legend')]);
    assert.match(legend, /时序待核实/);
    assert.doesNotMatch(legend, /脚本正文|写前已选/);
  }
});

test('generator invocations inside shell chains keep the earlier unknown timing', async (t) => {
  for (const command of [
    'cd /trial && node scaffold.mjs',
    'node scaffold.mjs; true',
    'echo start; env MODE=draft node scaffold.mjs',
    'MODE=draft node scaffold.mjs',
    "cat <<'EOF'\nexample\nEOF\nnode scaffold.mjs",
  ]) {
    const [legend] = await report(t, [{ args: { command } }, guidance, write('Legend')]);
    assert.match(legend, /时序待核实.*native.jsonl:1 → native.jsonl:2/);
    assert.doesNotMatch(legend, /写前已选/);
  }
});

test('echoed and heredoc script text is not a generator invocation', async (t) => {
  for (const command of [
    "echo 'node scaffold.mjs; node other.mjs'",
    "echo example='ignored; node scaffold.mjs'",
    "LABEL='ignored; node example.mjs' echo safe",
    "printf '%s' 'example\nnode scaffold.mjs'",
    "cat <<'EOF'\nnode scaffold.mjs\nEOF",
  ]) {
    const [legend] = await report(t, [{ args: { command } }, guidance, write('Legend')]);
    assert.doesNotMatch(legend, /时序待核实/);
    assert.match(legend, /写前已选/);
  }
});
