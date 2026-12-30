import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  command,
  configure,
  initializeGit,
  invoke,
  isSourcePath,
  probe,
  saveSource,
  verifyPraxisHook,
} from '../native.mjs';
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
    const { hooks } = JSON.parse(fs.readFileSync(inside(path, 'hooks/hooks.json'), 'utf8'));
    assert(
      hooks?.UserPromptSubmit?.some((group) => group.hooks?.length),
      '缺少 UserPromptSubmit Hook',
    );
    verifyPraxisHook(agent, options, path, out);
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
  assert.equal(digest(file), signature, '客户端配置变化');
  if (plugin) assert.equal(scan(plugin).digest, product.digest, '插件包变化');
  fs.copyFileSync(file, join(out, 'config.toml'));
}

export function sessionEvidence(options, out, settings, enabled, prompt) {
  const log = archiveLog(options.env.CODEX_HOME, out);
  assert(log, '缺少唯一会话');
  return verifySessionLog(log, settings, enabled, prompt);
}

function archiveLog(home, out) {
  assert(home, '缺少隔离 CODEX_HOME');
  const sessions = fs.globSync('sessions/**/*.jsonl', { cwd: home });
  if (sessions.length !== 1) return;
  const log = join(out, 'session.jsonl');
  const source = inside(home, sessions[0]);
  if (fs.existsSync(log))
    assert.equal(digest(inside(out, 'session.jsonl')), digest(source), '原生日志变化');
  else
    publishArchive(log, (pending) => fs.copyFileSync(source, pending, fs.constants.COPYFILE_EXCL));
  return log;
}

export function verifySessionLog(log, settings, enabled, prompt) {
  const records = lines(fs.readFileSync(log, 'utf8'));
  const contexts = records.filter((event) => event.type === 'turn_context');
  assert(
    contexts.length &&
      contexts.every(
        ({ payload }) => payload.model === settings.model && payload.effort === settings.effort,
      ),
    '实际模型或推理档位不符',
  );
  function messages(role) {
    return records.flatMap(({ type, payload }) => {
      if (role === 'user' && type !== 'response_item') return [];
      if (payload?.type !== 'message' || payload.role !== role) return [];
      if (typeof payload.content === 'string') return [payload.content];
      return payload.content.flatMap((part) => (typeof part.text === 'string' ? [part.text] : []));
    });
  }
  if (prompt !== undefined) {
    assert(
      typeof prompt === 'string' && prompt.trim() && messages('user').includes(prompt),
      '独立复核完整提示实收字节不符',
    );
  }
  // 技能目录也列出 source-guidance。开启组只计实际提醒，关闭组仍拒绝泄露技能。
  const hooks = messages('developer').filter((text) => {
    if (!enabled) return text.includes('source-guidance');
    return (
      text.startsWith('源码实现：') &&
      text.includes('/source-guidance/SKILL.md') &&
      text.includes('/source-review/SKILL.md')
    );
  });
  assert.equal(hooks.length, enabled ? 1 : 0, '实际提醒与登记组不符');
  return records;
}

export function preflightPosition(options) {
  return runPosition({ ...options, preflight: true });
}

// 由入口在核对整轮登记后调用。位置目录独占创建，中断也保留原件。
export function runPosition(
  {
    slot,
    settings,
    out,
    agent,
    client,
    product,
    preflight = false,
    login: credential,
    beforeInvoke,
  },
  verification,
) {
  const { model, effort, timeout } = verification ? settings.reviewer : settings;
  assert.match(model, /^[a-zA-Z0-9][a-zA-Z0-9._:/+-]*$/);
  assert.match(effort, /^(none|minimal|low|medium|high|xhigh|max|ultra|persistent)$/);
  assert(Number.isSafeInteger(timeout) && timeout > 0, '时限无效');
  assert.equal(digest(agent), settings.binary, '客户端摘要不符');
  assert.equal(digest(process.execPath), settings.node, '工具摘要不符');
  assert.equal(Boolean(product), !verification && slot.group !== 'disabled', '产品组不符');
  fs.mkdirSync(out, { mode: 0o700 });
  const scratch = fs.mkdtempSync(join(fs.realpathSync(tmpdir()), 'session-'));
  let retained = false;
  try {
    const work = fs.mkdtempSync(join(scratch, 'p-'));
    const home = fs.mkdtempSync(join(scratch, 'h-'));
    const tools = join(scratch, 'bin');
    fs.mkdirSync(tools);
    fs.copyFileSync(process.execPath, join(tools, 'node'));
    const login = fs.realpathSync(credential ?? join(client, 'auth.json'));
    const readonly = !!verification || slot.direction === 'review';
    const input = verification ? preparePacket(work, out, verification) : assemble(slot, work);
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
    verifyClient({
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
      ...(verification && { verification: verification.binding }),
    };
    fs.writeFileSync(join(out, 'binding.json'), JSON.stringify(binding));
    assert.deepEqual(scan(work).files, scan(join(out, 'input')).files, '预检改变了起点');
    assert.equal(scan(join(work, '.git')).digest, git, '初始索引变化');
    if (preflight) return binding;
    if (beforeInvoke && !beforeInvoke()) return;
    const owner = fs.realpathSync(out);
    const site = { scratch, home, work, login, owner, binding: fingerprint(binding) };
    fs.writeFileSync(join(scratch, 'owner.json'), JSON.stringify(site), { flag: 'wx' });
    fs.writeFileSync(join(out, 'site.json'), JSON.stringify(site), { flag: 'wx' });
    retained = true;
    const result = invoke({ agent, login, options, out, prompt: input.prompt, seconds: timeout });
    if (result.error) throw result.error;
    const record = archiveSession(out, site, binding);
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

function preparePacket(work, out, { raw, prompt, identity }) {
  fs.writeFileSync(join(work, 'verification.json'), raw, { flag: 'wx' });
  fs.writeFileSync(join(out, 'verification.json'), raw, { flag: 'wx' });
  return { prompt, identity, tree: scan(work).digest };
}

function readJSON(out, name) {
  return JSON.parse(fs.readFileSync(inside(out, name), 'utf8'));
}

// 现场路径来自磁盘，清理前必须同时核对现场和所属位置，不能只相信路径前缀。
function ownedSite(out) {
  const site = readJSON(out, 'site.json');
  const { scratch, work, home } = site;
  assert.equal(site.owner, fs.realpathSync(out), '临时现场不属于当前位置');
  assert.equal(dirname(scratch), fs.realpathSync(tmpdir()));
  assert.match(basename(scratch), /^session-[a-zA-Z0-9]{6}$/);
  assert.equal(fs.realpathSync(scratch), scratch);
  assert.deepEqual(readJSON(scratch, 'owner.json'), site, '临时现场归属变化');
  for (const dir of [work, home]) {
    assert.equal(dirname(dir), scratch);
    assert.equal(inside(scratch, basename(dir)), dir);
  }
  assert.equal(inside(home, '.codex'), join(home, '.codex'));
  return site;
}

// 调度进程已确认原工作进程退出。若原生客户端可能仍活跃，保留其现场及名额。
export function recoverSession(out) {
  const sealed = fs.existsSync(join(out, 'seal.sha256')) ? verifyPosition(out) : null;
  if (
    sealed &&
    (!fs.existsSync(join(out, 'site.json')) || !fs.existsSync(readJSON(out, 'site.json').scratch))
  )
    return sealed;
  const site = ownedSite(out);
  const auth = join(site.home, '.codex/auth.json');
  if (!fs.existsSync(join(out, 'exit.json'))) {
    const pid = Number(fs.readFileSync(inside(out, 'native.pid'), 'utf8'));
    assert(Number.isSafeInteger(pid) && pid > 0, '原生进程身份不明');
    try {
      process.kill(pid, 0);
      throw Object.assign(new Error('原生进程可能仍在运行'), { code: 'SESSION_RUNNING' });
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
  if (fs.lstatSync(auth, { throwIfNoEntry: false })) {
    assert.equal(fs.readlinkSync(auth), site.login, '临时登录链接归属变化');
    fs.unlinkSync(auth);
  }
  const binding = readJSON(out, 'binding.json');
  assert.equal(fingerprint(binding), site.binding, '现场登记变化');
  let record = sealed?.record;
  if (!sealed) {
    try {
      record = archiveSession(out, site, binding);
    } catch (error) {
      if (error.recoverable) error.recoverable = readJSON(out, 'exit.json').status === 0;
      throw error;
    }
  }
  fs.rmSync(site.scratch, { recursive: true });
  return { binding, record };
}

// 只发布完整副本。若复制途中掉电，原现场和未发布副本均留在本地。
function publishArchive(path, write) {
  const pending = path + '.pending-' + randomUUID();
  try {
    write(pending);
    fs.renameSync(pending, path);
  } catch (error) {
    if (!(error instanceof assert.AssertionError)) error.recoverable = true;
    throw error;
  }
}

function saveJSON(out, name, value) {
  if (fs.existsSync(join(out, name)))
    assert.deepEqual(readJSON(out, name), value, name + ' 已变化');
  else
    publishArchive(join(out, name), (pending) =>
      fs.writeFileSync(pending, JSON.stringify(value), { flag: 'wx' }),
    );
}

function archiveSession(out, { home, work }, binding) {
  const { slot, settings, product, verification } = binding;
  const config = inside(home, '.codex');
  const receipt = fs.existsSync(join(out, 'exit.json')) ? readJSON(out, 'exit.json') : null;
  // 中断日志可能有半行，先留原件，不按完整会话解析。
  if (receipt?.status !== 0) archiveLog(config, out);
  const source = join(out, 'source');
  if (!fs.existsSync(source)) publishArchive(source, (pending) => saveSource(work, pending));
  assert(receipt, '缺少原生客户端退出凭据 exit.json');
  const { status, seconds } = receipt;
  assert(Number.isFinite(seconds) && seconds >= 0, '会话用时缺测');
  const summary = {
    status,
    seconds,
    source: scan(inside(out, 'source')).digest,
    events: digest(inside(out, 'events.jsonl')),
  };
  const tracked = scan(work).inventory.filter(({ file }) => isSourcePath(file));
  if (summary.source !== fingerprint(tracked))
    throw Object.assign(new Error('交付与现场不符'), { recoverable: status === 0 });
  if (fs.existsSync(join(out, 'answer.txt'))) summary.answer = digest(inside(out, 'answer.txt'));
  saveJSON(out, 'summary.json', summary);
  assert.equal(status, 0, status === 124 ? '会话超时' : '客户端异常');
  if (verification)
    assert.equal(digest(inside(out, 'verification.json')), verification.packetDigest, '复核包变化');
  const prompt = fs.readFileSync(inside(out, 'prompt.md'), 'utf8');
  assert.equal(sha256(prompt), binding.prompt, '发送材料变化');
  const records = sessionEvidence(
    { env: { CODEX_HOME: config } },
    out,
    verification ? settings.reviewer : settings,
    !!product,
    verification ? prompt : undefined,
  );
  assert.equal(
    digest(inside(config, 'config.toml')),
    digest(inside(out, 'config.toml')),
    '客户端配置变化',
  );
  if (product)
    assert.equal(
      scan(inside(config, 'plugins/cache/praxis/praxis/' + product.version)).digest,
      product.digest,
      '插件包变化',
    );
  const events = lines(fs.readFileSync(inside(out, 'events.jsonl'), 'utf8'));
  if (verification || slot.direction === 'review') {
    assert.equal(summary.source, binding.input, '审查工作树变化');
    assert.equal(scan(inside(work, '.git')).digest, binding.git, '审查提交或索引变化');
    assert(
      !events.some((e) => e.item?.type === 'file_change' || e.type === 'file_change'),
      '审查含写入事件',
    );
  }
  const completed = events.filter((e) => e.type === 'turn.completed');
  assert.equal(completed.length, 1, '缺少唯一完成事件');
  assert(
    summary.answer && fs.readFileSync(inside(out, 'answer.txt'), 'utf8').trim(),
    '缺少会话原答',
  );
  const thread = events.filter((e) => e.type === 'thread.started');
  assert.equal(thread.length, 1, '缺少唯一会话身份');
  const session = thread[0].thread_id;
  assert(typeof session === 'string' && session.trim(), '缺少会话身份');
  const headers = records.filter((e) => e.type === 'session_meta');
  if (verification || settings.reviewer || headers.length) {
    assert.deepEqual(
      headers.map((e) => e.payload.id),
      [session],
      '原生日志与执行会话不符',
    );
    const { cwd, source } = headers[0].payload;
    if (cwd) assert.equal(cwd, work, '原生日志来自其他工作区');
    if (source) assert.equal(source, 'exec', '非独立原生客户端');
  }
  const completion = records.find((e) => e.payload?.type === 'task_complete');
  if (completion)
    assert(
      completion.payload.last_agent_message?.trim() ===
        fs.readFileSync(inside(out, 'answer.txt'), 'utf8').trim(),
      '原答与原生日志不符',
    );
  const usage = tokenUsage(completed[0].usage);
  const responses = responseUsage(records, session);
  if (responses) {
    assert.equal(responses.tokens, usage.tokens, '逐笔用量与整场不符');
    assert.equal(responses.uncachedInput, usage.uncachedInput, '逐笔用量与整场不符');
  }
  const toolEvents = countTools(events);
  if (verification) {
    assert.equal(toolEvents, 0, '独立复核读取越界');
    assert(
      !records.some(({ payload }) =>
        ['function_call', 'custom_tool_call', 'web_search_call'].includes(payload?.type),
      ),
      '独立复核读取越界',
    );
    assert.notEqual(session, verification.author, '复核不能使用受测会话');
  }
  const record = {
    role: verification ? 'verification' : slot.direction,
    session,
    reused: false,
    seconds,
    ...usage,
    ...(responses && { requests: responses.requests }),
    toolEvents,
  };
  saveJSON(out, 'usage.json', record);
  const seal = scan(out).digest;
  publishArchive(join(out, 'seal.sha256'), (pending) =>
    fs.writeFileSync(pending, seal, { flag: 'wx' }),
  );
  return record;
}

function countTools(events) {
  return events.filter(
    (e) =>
      e.type === 'item.completed' &&
      ['command_execution', 'file_change', 'mcp_tool_call', 'web_search'].includes(e.item?.type),
  ).length;
}

function tokenUsage(usage) {
  for (const key of ['input_tokens', 'output_tokens', 'cached_input_tokens'])
    assert(Number.isSafeInteger(usage?.[key]) && usage[key] >= 0, '原始用量缺测 ' + key);
  assert(usage.cached_input_tokens <= usage.input_tokens, '缓存输入异常');
  return {
    tokens: usage.input_tokens + usage.output_tokens,
    uncachedInput: usage.input_tokens - usage.cached_input_tokens,
  };
}

export function responseUsage(records, session, partial = false) {
  const responses = new Map();
  let gap;
  for (const { type, payload } of records) {
    if (type !== 'token_usage_record' && payload?.type !== 'token_usage_record') continue;
    const id = payload?.response_id;
    if (
      partial &&
      (typeof id !== 'string' || !id.trim() || (payload.thread_id && payload.thread_id !== session))
    ) {
      gap = '响应标识或会话不符';
      continue;
    }
    assert(typeof id === 'string' && id.trim(), '缺少响应标识');
    if (payload.thread_id) assert.equal(payload.thread_id, session, '用量跨会话');
    if (responses.has(id)) {
      if (!isDeepStrictEqual(responses.get(id), payload.usage)) {
        assert(partial, '响应费用冲突');
        responses.set(id, null);
        gap = '响应费用冲突';
      }
    } else responses.set(id, payload.usage);
  }
  let result;
  for (const row of responses.values()) {
    try {
      const usage = tokenUsage(row);
      result ??= { tokens: 0, uncachedInput: 0, requests: 0 };
      result.requests++;
      result.tokens += usage.tokens;
      result.uncachedInput += usage.uncachedInput;
    } catch (error) {
      if (!partial) throw error;
      gap ??= error.message;
    }
  }
  return gap ? { ...result, usageGap: gap } : result;
}

// 中断可能留下未写完的最后一行。只从可解析的完整事件中取得用量下界。
function completeLines(file) {
  const result = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      if (row && typeof row === 'object') result.push(row);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }
  return result;
}

export function partialUsage(out) {
  const result = {};
  const events = fs.existsSync(join(out, 'events.jsonl'))
    ? completeLines(inside(out, 'events.jsonl'))
    : [];
  const session = events.find((e) => e.type === 'thread.started')?.thread_id;
  if (typeof session === 'string' && session.trim()) result.session = session;
  if (events.length) result.toolEvents = countTools(events);
  if (fs.existsSync(join(out, 'exit.json'))) {
    const seconds = completeLines(inside(out, 'exit.json'))[0]?.seconds;
    if (Number.isFinite(seconds) && seconds >= 0) result.seconds = seconds;
  }
  const completed = events.find((e) => e.type === 'turn.completed');
  if (completed) {
    try {
      return { ...result, ...tokenUsage(completed.usage) };
    } catch {
      // 完成事件可能缺字段，仍尝试逐笔核实。
    }
  }
  let log;
  if (fs.existsSync(join(out, 'session.jsonl'))) log = inside(out, 'session.jsonl');
  else if (fs.existsSync(join(out, 'site.json'))) {
    try {
      const { home } = ownedSite(out);
      const config = join(home, '.codex');
      const sessions = fs.globSync('sessions/**/*.jsonl', { cwd: config });
      if (sessions.length === 1) log = inside(config, sessions[0]);
    } catch (error) {
      // 现场已被回收仍保留独立事件流里的会话身份、工具数和用时。
      return { ...result, usageGap: error.message };
    }
  }
  if (!log) return result;
  const records = completeLines(log);
  const id = records.find((e) => e.type === 'session_meta')?.payload?.id;
  if (id && session && id !== session) return result;
  if (typeof id === 'string' && id.trim()) result.session = id;
  return { ...result, ...responseUsage(records, result.session, true) };
}
