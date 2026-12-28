import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { command, configure, initializeGit, invoke, probe, saveSource } from '../native.mjs';
import { fingerprint, inside, scan, sha256 } from '../evaluators/source/snapshot.mjs';
import { assemble } from './inputs.mjs';

const root = resolve(import.meta.dirname, '../..');
const digest = (file) => sha256(fs.readFileSync(file));
const lines = (text) =>
  text
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));

function verifyClient({ agent, options, tools, login, readonly, project, out, settings, product }) {
  const cli = (...args) => command(agent, args, options);
  const config = options.env.CODEX_HOME;
  const file = join(config, 'config.toml');
  const signature = digest(file);
  assert.equal(cli('--version'), settings.client, '客户端版本不符');
  const installed = JSON.parse(cli('plugin', 'list', '--json')).installed.filter(
    (item) => item.enabled,
  );
  fs.writeFileSync(join(out, 'plugins.json'), JSON.stringify(installed));
  assert(!JSON.parse(cli('mcp', 'list', '--json')).some((item) => item.enabled), '存在未授权工具');
  assert.deepEqual(
    installed.map((item) => item.pluginId),
    product ? ['praxis@praxis'] : [],
    '插件身份不符',
  );
  let plugin;
  if (product) {
    assert.equal(installed[0].version, product.version, '插件版本不符');
    const path = inside(config, 'plugins/cache/praxis/praxis/' + product.version);
    assert.equal(scan(path).digest, product.digest, '插件包摘要不符');
    plugin = path;
  }
  const entry = fs
    .readdirSync(options.cwd)
    .find((name) => fs.statSync(join(options.cwd, name)).isFile());
  const denied = [
    login,
    file,
    join(out, 'prompt.md'),
    join(import.meta.dirname, project, 'roots.json'),
    join(root, 'README.md'),
  ];
  assert.equal(
    cli(
      'sandbox',
      '-P',
      'pilot',
      '--',
      join(tools, 'node'),
      '-e',
      '(' + probe + ')(...JSON.parse(process.argv[1]))',
      JSON.stringify([readonly, entry, ...denied]),
    ),
    'isolated',
    '隔离预检失败',
  );
  function unchanged() {
    assert.equal(digest(file), signature, '客户端配置变化');
    if (plugin) assert.equal(scan(plugin).digest, product.digest, '插件包变化');
  }
  unchanged();
  fs.copyFileSync(file, join(out, 'config.toml'));
  return unchanged;
}

function sessionEvidence(home, out, settings, enabled) {
  const sessions = fs.globSync('sessions/**/*.jsonl', { cwd: home });
  assert.equal(sessions.length, 1, '缺少唯一会话');
  const log = inside(home, sessions[0]);
  fs.copyFileSync(log, join(out, 'session.jsonl'));
  verifySessionLog(log, settings, enabled);
}

export function verifySessionLog(log, settings, enabled) {
  const records = lines(fs.readFileSync(log, 'utf8'));
  const contexts = records.filter((event) => event.type === 'turn_context');
  assert(
    contexts.length &&
      contexts.every(
        ({ payload }) => payload.model === settings.model && payload.effort === settings.effort,
      ),
    '实际模型或推理档位不符',
  );
  // 技能目录也列出 source-guidance。开启组只计实际提醒，关闭组仍拒绝泄露技能。
  const messages = records.flatMap(({ payload }) => {
    if (payload?.type !== 'message' || payload.role !== 'developer') return [];
    if (typeof payload.content === 'string') return [payload.content];
    return payload.content.flatMap((part) => (typeof part.text === 'string' ? [part.text] : []));
  });
  const hooks = messages.filter((text) => {
    if (!enabled) return text.includes('source-guidance');
    return (
      text.startsWith('源码实现：') &&
      text.includes('/source-guidance/SKILL.md') &&
      text.includes('/source-review/SKILL.md')
    );
  });
  assert.equal(hooks.length, enabled ? 1 : 0, '实际提醒与登记组不符');
}

// 由入口在核对整轮登记后调用。位置目录独占创建，中断也保留原件。
export function runPosition({ slot, settings, out, agent, client, product, preflight = false }) {
  const { model, effort, timeout } = settings;
  assert.match(model, /^[a-zA-Z0-9][a-zA-Z0-9._:/+-]*$/);
  assert.match(effort, /^(none|minimal|low|medium|high|xhigh|max|ultra|persistent)$/);
  assert(Number.isSafeInteger(timeout) && timeout > 0, '时限无效');
  assert.equal(digest(agent), settings.binary, '客户端摘要不符');
  assert.equal(digest(process.execPath), settings.node, '工具摘要不符');
  assert.equal(Boolean(product), slot.group !== 'disabled', '产品组不符');
  fs.mkdirSync(out, { mode: 0o700 });
  const scratch = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), 'session-'));
  let retained = false;
  try {
    const work = fs.mkdtempSync(join(scratch, 'p-'));
    const home = fs.mkdtempSync(join(scratch, 'h-'));
    const tools = join(scratch, 'bin');
    fs.mkdirSync(tools);
    fs.copyFileSync(process.execPath, join(tools, 'node'));
    const login = fs.realpathSync(join(client, 'auth.json'));
    const readonly = slot.direction === 'review';
    const input = assemble(slot, work);
    assert.equal(input.identity, settings.inputs[slot.project], '输入版本不符');
    fs.writeFileSync(join(out, 'prompt.md'), input.prompt);
    saveSource(work, join(out, 'input'));
    const tree = initializeGit(work, home);
    const git = scan(join(work, '.git')).digest;
    const options = configure({
      work,
      home,
      tools,
      agent,
      root,
      login,
      model,
      effort,
      client,
      readonly,
      praxis: !!product,
    });
    const unchanged = verifyClient({
      agent,
      options,
      tools,
      login,
      readonly,
      project: slot.project,
      out,
      settings,
      product,
    });
    const binding = {
      slot,
      tree,
      git,
      settings,
      product,
      identity: input.identity,
      prompt: sha256(input.prompt),
      input: input.tree,
    };
    fs.writeFileSync(join(out, 'binding.json'), JSON.stringify(binding));
    assert.deepEqual(scan(work).files, scan(join(out, 'input')).files, '预检改变了起点');
    assert.equal(scan(join(work, '.git')).digest, git, '初始索引变化');
    if (preflight) return binding;
    retained = true;
    const result = invoke({ agent, login, options, out, prompt: input.prompt, seconds: timeout });
    const seconds = result.elapsedSeconds;
    saveSource(work, join(out, 'source'));
    const summary = {
      status: result.status,
      seconds,
      source: scan(join(out, 'source')).digest,
      events: digest(join(out, 'events.jsonl')),
    };
    const answer = join(out, 'answer.txt');
    if (fs.existsSync(answer)) summary.answer = digest(answer);
    fs.writeFileSync(join(out, 'summary.json'), JSON.stringify(summary));
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.status === 124 ? '会话超时' : '客户端异常');
    sessionEvidence(options.env.CODEX_HOME, out, settings, !!product);
    const events = lines(result.stdout);
    unchanged();
    if (readonly) {
      assert.equal(summary.source, input.tree, '审查工作树变化');
      assert.equal(scan(join(work, '.git')).digest, git, '审查提交或索引变化');
      assert(
        !events.some((e) => e.item?.type === 'file_change' || e.type === 'file_change'),
        '审查含写入事件',
      );
    }
    const completed = events.filter((e) => e.type === 'turn.completed');
    assert.equal(completed.length, 1, '缺少唯一完成事件');
    assert(summary.answer && fs.readFileSync(answer, 'utf8').trim(), '缺少会话原答');
    const session = events.find((e) => e.type === 'thread.started')?.thread_id;
    assert(session, '缺少会话身份');
    const usage = completed[0].usage;
    for (const key of ['input_tokens', 'output_tokens', 'cached_input_tokens']) {
      assert(Number.isSafeInteger(usage?.[key]) && usage[key] >= 0, '原始用量缺测 ' + key);
    }
    assert(usage.cached_input_tokens <= usage.input_tokens, '缓存输入异常');
    const record = {
      role: slot.direction,
      session,
      reused: false,
      seconds,
      tokens: usage.input_tokens + usage.output_tokens,
      uncachedInput: usage.input_tokens - usage.cached_input_tokens,
      toolEvents: events.filter(
        (e) =>
          e.type === 'item.completed' &&
          ['command_execution', 'file_change', 'mcp_tool_call', 'web_search'].includes(
            e.item?.type,
          ),
      ).length,
    };
    fs.writeFileSync(join(out, 'usage.json'), JSON.stringify(record));
    fs.writeFileSync(join(out, 'seal.sha256'), scan(out).digest, { flag: 'wx' });
    retained = false;
    return record;
  } catch (error) {
    fs.writeFileSync(
      join(out, 'error.txt'),
      error.message + (retained ? '\n保留现场 ' + scratch : ''),
    );
    throw error;
  } finally {
    if (!retained) fs.rmSync(scratch, { recursive: true, force: true });
  }
}

export function verifyPosition(out) {
  const { inventory } = scan(out);
  const seal = fs.readFileSync(inside(out, 'seal.sha256'), 'utf8');
  assert.equal(
    fingerprint(inventory.filter((item) => item.file !== 'seal.sha256')),
    seal,
    '已封存的位置原件变化',
  );
  const read = (file) => JSON.parse(fs.readFileSync(inside(out, file), 'utf8'));
  return { binding: read('binding.json'), record: read('usage.json') };
}
