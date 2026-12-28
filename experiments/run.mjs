import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { command, configure, initializeGit, invoke, probe, saveSource } from './native.mjs';

const root = resolve(import.meta.dirname, '..');
const entries = {
  'role-coverage': 'src/options.ts',
  'order-cancellation': 'src/submit.ts',
  'async-save': 'src/profile.ts',
  'user-editor': 'src/UserList.tsx',
};

function newBatch() {
  fs.mkdirSync(runs, { recursive: true, mode: 0o700 });
  const today = new Date().toLocaleDateString('sv-SE');
  for (let i = 1; i <= 999; i++) {
    const dir = join(runs, today + '-' + String(i).padStart(3, '0'));
    try {
      fs.mkdirSync(dir, { mode: 0o700 });
      return dir;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  throw new Error('No more batch numbers are available for today.');
}

function readOptions() {
  try {
    const { values, positionals, tokens } = parseArgs({
      allowPositionals: true,
      tokens: true,
      options: {
        model: { type: 'string', default: 'gpt-6.2-sol' },
        effort: { type: 'string', default: 'high' },
        preflight: { type: 'boolean', default: false },
      },
    });
    const names = tokens.filter((t) => t.kind === 'option').map((t) => t.name);
    assert.equal(new Set(names).size, names.length, 'Specify each option only once.');
    assert(
      positionals.length === 1 && Object.hasOwn(entries, positionals[0]),
      'Expected one supported task.',
    );
    assert.match(values.model, /^[a-zA-Z0-9][a-zA-Z0-9._:/+-]*$/, 'Invalid model ID.');
    assert.match(
      values.effort,
      /^(none|minimal|low|medium|high|xhigh|max|ultra|persistent)$/,
      'Invalid reasoning effort.',
    );
    return { ...values, name: positionals[0] };
  } catch (error) {
    console.error(error.message);
    console.error(
      `Usage: node experiments/run.mjs <${Object.keys(entries).join('|')}> [--model ID] [--effort LEVEL] [--preflight]`,
    );
    process.exit(2);
  }
}

const { name, model, effort, preflight } = readOptions();
const task = join(import.meta.dirname, 'tasks', name);
const evaluator = join(task, 'evaluate.mjs');
const runs = join(import.meta.dirname, 'runs', name);
const entry = entries[name];
const commit = command('git', ['rev-parse', 'HEAD']);
assert.equal(
  command('git', ['status', '--porcelain', '--', task, join(task, '../project.mjs')]),
  '',
  'Commit the task and evaluator changes before running the experiment.',
);
const frozen = commit + ':experiments/tasks/' + name + '/';
const seed = execFileSync('git', ['archive', frozen + 'seed'], { cwd: root });
const prompts = {
  initial: command('git', ['show', frozen + 'develop.md']),
  predict: command('git', ['show', frozen + 'understand.md']),
  modified: command('git', ['show', frozen + 'modify.md']),
};
const batch = newBatch();
console.log(batch);
fs.writeFileSync(join(batch, 'calibration.txt'), command(process.execPath, [evaluator]) + '\n');
fs.writeFileSync(
  join(batch, 'run.txt'),
  [commit, process.version, preflight ? 'preflight' : 'experiment'].join('\n') + '\n',
);

const { default: getExePath } = await import(
  new URL('./getExePath.js', import.meta.resolve('typescript'))
);
const agent = fs.realpathSync(command('/usr/bin/which', ['codex']));
const client = fs.realpathSync(process.env.CODEX_HOME || join(homedir(), '.codex'));
const login = fs.realpathSync(join(client, 'auth.json'));
const manifest = join(batch, 'run.txt');
const scratch = fs.mkdtempSync(join(homedir(), '.role-'));
const tools = join(scratch, 'bin');

function prepare(id, source) {
  const work = fs.mkdtempSync(join(scratch, 'p-'));
  const home = fs.mkdtempSync(join(scratch, 'h-'));
  const out = join(batch, String(id));
  fs.mkdirSync(out);
  if (source) {
    for (const file of ['package.json', 'tsconfig.json', 'src']) {
      fs.cpSync(join(source, file), join(work, file), { recursive: true });
    }
  } else command('tar', ['-xf', '-'], { cwd: work, input: seed });
  const tree = initializeGit(work, home);
  const readonly = id === 2 || id === 3;
  const options = configure({
    work,
    home,
    praxis: id === 1,
    readonly,
    tools,
    agent,
    root,
    login,
    model,
    effort,
    client,
    modules: name === 'user-editor' ? join(scratch, 'node_modules') : undefined,
  });
  return { id, out, work, tree, readonly, options };
}

function verify(cell, peer) {
  const { id, out, tree, readonly, options } = cell;
  const cli = (...args) => command(agent, args, options);
  const plugins = JSON.parse(cli('plugin', 'list', '--json')).installed;
  fs.writeFileSync(join(out, 'plugins.json'), JSON.stringify(plugins));
  assert.deepEqual(
    plugins.filter((p) => p.enabled).map((p) => p.pluginId),
    id === 1 ? ['praxis@praxis'] : [],
  );
  assert(
    !JSON.parse(cli('mcp', 'list', '--json')).some((p) => p.enabled),
    'Disable all MCP servers before running the experiment.',
  );
  const sandbox = (...args) => cli('sandbox', '-P', 'pilot', '--', ...args);
  const denied = [
    join(peer.work, '.git/HEAD'),
    join(root, 'README.md'),
    evaluator,
    join(options.env.CODEX_HOME, 'config.toml'),
    login,
    manifest,
  ];
  assert.equal(
    sandbox(
      join(tools, 'node'),
      '-e',
      '(' + probe + ')(...JSON.parse(process.argv[1]))',
      JSON.stringify([readonly, entry, ...denied]),
    ),
    'isolated',
  );
  assert.equal(sandbox(join(tools, 'tsc'), '--version'), 'Version 7.0.2');
  if (name === 'user-editor' && id < 2) sandbox(join(tools, 'tsc'), '--noEmit');
  if (id === 1) {
    const plugin = join(
      options.env.CODEX_HOME,
      'plugins/cache/praxis/praxis',
      plugins.find((p) => p.enabled).version,
    );
    // 源码构建查找 praxis-local，当前实验使用已安装的 praxis 市场。
    const installed = fs.realpathSync(command('/usr/bin/which', ['praxis']));
    const helper = pathToFileURL(join(dirname(installed), 'hosts/codex-hook-status.js')).href;
    const state = command(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import {readCodexHookState} from ${JSON.stringify(helper)};
       console.log(await readCodexHookState(process.argv[1]));`,
        plugin,
      ],
      { cwd: options.cwd, env: { ...options.env, PATH: dirname(agent) + ':' + options.env.PATH } },
    );
    assert.equal(state, 'available', 'The Praxis hook is unavailable.');
    sandbox('/bin/cat', join(plugin, 'skills/source-guidance/SKILL.md'));
  }
  fs.writeFileSync(join(out, 'preflight.txt'), tree + '\nisolated\n');
  console.log(id, 'Preflight passed', tree);
}

function execute(cell, mode, original) {
  const { id, work, out, options } = cell;
  const home = options.env.CODEX_HOME;
  let answer = join(out, 'answer.txt');
  const source = join(out, 'source');
  console.log(id, mode);
  saving = true;
  const result = invoke({ agent, login, options, out, prompt: prompts[mode], seconds: 300 });
  saveSource(work, source);
  const events = (result.stdout ?? '').trim().split('\n');
  const turns = events
    .filter((line) => line.endsWith('}') && line.includes('"turn.completed"'))
    .map((line) => JSON.parse(line))
    .filter((event) => event.type === 'turn.completed')
    .map((event) => event.usage);
  const summary = {
    mode,
    model,
    effort,
    seconds: result.elapsedSeconds,
    status: result.status,
    turns,
  };
  fs.writeFileSync(join(out, 'summary.json'), JSON.stringify(summary));
  if (result.error) throw result.error;
  if (result.status === 124) {
    saving = false;
    console.error(id, 'Session timed out. The source and logs were saved.');
    return;
  }
  assert.equal(result.status, 0, 'Codex failed. Check ' + out + '/stderr');
  const logs = fs.globSync('sessions/**/*.jsonl', { cwd: home });
  assert.equal(logs.length, 1, 'Cannot verify the hook for this session.');
  const records = fs.readFileSync(join(home, logs[0]), 'utf8').trim().split('\n');
  const actual = records
    .map((line) => JSON.parse(line))
    .find((event) => event.type === 'turn_context')?.payload;
  assert(actual, 'Missing session metadata. Cannot verify the model and reasoning effort.');
  summary.actualModel = actual.model;
  summary.actualEffort = actual.effort;
  fs.writeFileSync(join(out, 'summary.json'), JSON.stringify(summary));
  const hooks = records
    .filter((line) => line.includes('source-guidance') && line.includes('源码实现'))
    .map((line) => JSON.parse(line).payload)
    .filter((p) => p.type === 'message' && p.role === 'developer')
    .map((p) => p.content);
  fs.writeFileSync(join(out, 'hook.json'), JSON.stringify(hooks));
  saving = false;
  assert.equal(actual.model, model, 'The session model differs from the requested model.');
  assert.equal(
    actual.effort,
    effort,
    'The session reasoning effort differs from the requested setting.',
  );
  assert.equal(
    hooks.length,
    id === 1 ? 1 : 0,
    'The Praxis reminder does not match the assigned group.',
  );
  if (mode === 'initial' && !fs.existsSync(join(source, entry))) {
    fs.writeFileSync(
      join(out, 'initial.json'),
      JSON.stringify({
        functional: false,
        coverage: 'unknown',
        reason: 'Missing submission entry point ' + entry + '.',
      }),
    );
    return;
  }
  if (mode === 'predict') {
    const text = fs.existsSync(answer) && fs.readFileSync(answer, 'utf8').trim();
    if (!text) {
      answer = join(out, 'missing.json');
      fs.writeFileSync(answer, '{}');
    } else {
      try {
        JSON.parse(text);
      } catch {
        fs.writeFileSync(
          join(out, 'predict.json'),
          JSON.stringify({
            reason: 'The response is not valid JSON. Review the saved response manually.',
          }),
        );
        return;
      }
    }
  }
  const inputs = mode === 'predict' ? [original, answer] : [source];
  const verdict = command(process.execPath, [evaluator, mode, ...inputs]);
  fs.writeFileSync(join(out, mode + '.json'), verdict + '\n');
  console.log(id, verdict);
  if (mode === 'initial' && JSON.parse(verdict).functional) return source;
}

function experiment(a, b) {
  const sources = [execute(a, 'initial'), execute(b, 'initial')];
  for (const [id, parent, mode] of [
    [2, 1, 'predict'],
    [3, 0, 'predict'],
    [4, 0, 'modified'],
    [5, 1, 'modified'],
  ]) {
    const source = sources[parent];
    if (!source) {
      fs.appendFileSync(
        manifest,
        `Skipped session ${id} because development sample ${parent} did not qualify for handoff.\n`,
      );
      continue;
    }
    const cell = prepare(id, source);
    verify(cell, parent === 0 ? b : a);
    execute(cell, mode, source);
  }
}

let saving = false;
try {
  fs.appendFileSync(
    manifest,
    command(agent, ['--version']) + '\n' + model + ' ' + effort + ' 300s\n',
  );
  fs.appendFileSync(
    manifest,
    '0=A initial, 1=B initial, 2=B predict, 3=A predict, 4=A modified, 5=B modified\n',
  );
  fs.cpSync(dirname(getExePath()), tools, { recursive: true });
  fs.copyFileSync(process.execPath, join(tools, 'node'));
  if (name === 'user-editor') {
    for (const pkg of ['react', '@types/react', 'csstype']) {
      fs.cpSync(join(task, 'node_modules', pkg), join(scratch, 'node_modules', pkg), {
        recursive: true,
      });
    }
  }
  const a = prepare(0);
  const b = prepare(1);
  assert.equal(a.tree, b.tree);
  verify(a, b);
  verify(b, a);
  if (preflight) verify(prepare(2), a);
  else experiment(a, b);
} catch (error) {
  fs.writeFileSync(join(batch, 'error.txt'), error.message);
  throw error;
} finally {
  if (saving) console.error('Failed to save the results. The workspace was kept at', scratch);
  else fs.rmSync(scratch, { recursive: true, force: true });
}
