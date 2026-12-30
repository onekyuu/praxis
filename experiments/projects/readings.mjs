import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { basename, isAbsolute, join } from 'node:path';
import { codexEvents } from '../evaluators/process/codex-logs.mjs';
import {
  fileChanges,
  message,
  reads,
  samePath,
  sectionEvidence,
  visibleText,
} from '../evaluators/process/event-evidence.mjs';
import { writeEvidence } from '../evaluators/process/write-evidence.mjs';
import { inside, scan, sha256 } from '../evaluators/source/snapshot.mjs';
import { independentInput } from '../native.mjs';
import { taskDirectory } from './checkpoint.mjs';
import { projects } from './inputs.mjs';

const vocabularyDigest = '446a9538cb6c348e3516120d7c08b09f57c36495e2acfffe59a5bf8b0cfb1a2d';

export function checkMeasurement(plan) {
  if (plan.measurement === undefined) return;
  const { kind, vocabulary } = plan.measurement;
  assert.deepEqual(plan.measurement, { kind: 'guidance-digest', vocabulary }, '未知计量条件');
  assert(['tuning', 'candidate'].includes(plan.purpose), kind + ' 需要稳定版与候选对照');
  assert(isAbsolute(vocabulary) && fs.lstatSync(vocabulary).isFile(), '请提供本地词表绝对路径');
  sections(plan.products);
  assert.deepEqual(tokenize(vocabulary, ['test']), [1], '正文计量工具不可用');
}

function sessionLog(subject, actor) {
  const events = fs
    .readFileSync(inside(subject, 'session.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((line, i) => ({ ref: i + 1, actor, raw: JSON.parse(line) }));
  return codexEvents(events);
}

export function processEvidence(subject, actor) {
  const events = sessionLog(subject, actor);
  const reminders = [];
  const truncated = [];
  const writes = [];
  const reviews = [];
  for (const event of events) {
    const { role, text } = message(event);
    if (role === 'developer' && text.startsWith('源码实现：')) reminders.push(event.ref);
    if (typeof event.result !== 'string') continue;
    if (/tokens truncated|truncated output/i.test(event.result)) truncated.push(event.ref);
    if (event.success !== true) continue;
    if (fileChanges(event).length) writes.push(event.call.ref);
    if (/\bgit\s+(?:diff|status)\b/.test(event.call?.args?.cmd)) reviews.push(event.ref);
  }
  // 记录可定位的动作，单凭差异查询不能证明已完成审查。
  return { reminders, truncated, writes, diffQueries: reviews };
}

// 只从核实过的产品包取得预期。去掉校验行和空行后必须逐字相等。
function sections({ stable, candidate }) {
  function documents({ source, digest }) {
    assert(isAbsolute(source) && fs.lstatSync(source).isDirectory(), '缺少计量所需的包目录');
    const files = scan(independentInput(source, { recursive: true }));
    assert.equal(files.digest, digest, '计量包与实际加载包不一致');
    return new Map(
      [...files.files].filter(([path]) =>
        /^references\/guidance\/(?!README\.md$)[^/]+\.md$/.test(path),
      ),
    );
  }
  const baseline = documents(stable);
  const plain = documents(candidate);
  assert.deepEqual([...baseline.keys()], [...plain.keys()], '两版正文文件不齐');
  const result = [];
  for (const [path, text] of baseline) {
    const lines = text.split('\n');
    const kept = [];
    const markers = [];
    for (const [i, line] of lines.entries()) {
      const match = /^> 正文 SHA-256：\x60([a-f0-9]{64})\x60$/.exec(line);
      if (!match) {
        kept.push(line);
        continue;
      }
      assert.equal(kept.pop(), '', '校验行缺少空行');
      const heading = kept.at(-1);
      assert(
        /^#{1,6} /.test(heading) && lines.filter((l) => l === heading).length === 1,
        '正文锚点无效或重名',
      );
      markers.push({
        path,
        heading,
        digest: match[1],
        stableLine: i - 1,
        candidateLine: kept.length,
      });
    }
    assert.equal(kept.join('\n'), plain.get(path), '正文存在校验行以外的变化 ' + path);
    for (const marker of markers) {
      const body = [];
      for (let i = marker.candidateLine + 1; i < kept.length; i++) {
        body.push(kept[i]);
        if (sha256(body.join('\n')) !== marker.digest) continue;
        const next = kept.slice(i + 1).find((line) => line.trim());
        assert(!next || /^#{1,6} /.test(next), '校验摘要未覆盖完整小节');
        break;
      }
      const value = body.join('\n');
      assert(value.trim() && sha256(value) === marker.digest, '正文与校验行不符');
      result.push({ ...marker, body: value });
    }
  }
  assert(result.length, '未找到可核实的正文校验行');
  return result;
}

// 词表只允许来自本机已知字节，避免 tiktoken 未命中缓存时自行下载。
function tokenize(vocabulary, texts) {
  independentInput(vocabulary);
  const code = `
import sys, json, hashlib, pathlib, tiktoken, tiktoken.load
raw = pathlib.Path(sys.argv[1]).read_bytes()
if tiktoken.__version__ != '0.12.0' or hashlib.sha256(raw).hexdigest() != sys.argv[2]:
    raise ValueError('tiktoken 0.12.0 / o200k_base 不匹配')
def local(url, *args, **kwargs):
    if not url.endswith('/o200k_base.tiktoken'):
        raise ValueError('禁止加载其他词表')
    return raw
tiktoken.load.read_file_cached = local
enc = tiktoken.get_encoding('o200k_base')
print(json.dumps([len(enc.encode_ordinary(t)) for t in json.load(sys.stdin)]))
`;
  let output;
  try {
    output = execFileSync('python3', ['-I', '-B', '-c', code, vocabulary, vocabularyDigest], {
      input: JSON.stringify(texts),
      encoding: 'utf8',
      timeout: 30000,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (cause) {
    const reason = cause.stderr?.trim().split('\n').at(-1) ?? cause.code;
    throw new Error(
      '离线分词失败，请核对 Python、tiktoken 0.12.0 和本地 o200k_base 词表，' + reason,
      { cause },
    );
  }
  const counts = JSON.parse(output);
  assert(
    Array.isArray(counts) &&
      counts.length === texts.length &&
      counts.every((n) => Number.isSafeInteger(n) && n >= 0),
    '分词结果缺测',
  );
  return counts;
}

function display(section, stable, numbered, escaped) {
  const { heading, digest, body } = section;
  const mark = '> 正文 SHA-256：\x60' + digest + '\x60\n\n';
  let text = heading + '\n\n' + (stable ? mark : '') + body;
  if (numbered) {
    const start = stable ? section.stableLine : section.candidateLine;
    text = text
      .split('\n')
      .map((line, i) => String(start + i).padStart(6) + '\t' + line)
      .join('\n');
  }
  return escaped ? JSON.stringify(text).slice(1, -1) : text;
}

function rawOutput(event) {
  const output = event.raw.payload.output;
  return typeof output === 'string' ? output : output.map((part) => part.text).join('\n');
}

function delivered(events, packageRoot, work) {
  const commands = new Map();
  const receipts = [];
  for (const event of events) {
    if (
      event.raw.type === 'event_msg' &&
      event.call?.name === 'exec_command' &&
      event.success &&
      event.result?.trim()
    ) {
      const text = event.result.trimEnd();
      const prior = commands.get(text);
      // 同一执行者在同目录重读同一命令可以认领一次，来源不同则不能靠相同输出认领。
      const same =
        prior &&
        prior.call.args.cmd === event.call.args.cmd &&
        prior.call.args.cwd === event.call.args.cwd;
      commands.set(text, prior === undefined || same ? event : null);
    }
    if (event.raw.type !== 'response_item' || typeof event.result !== 'string') continue;
    if (event.call.name !== 'exec') {
      receipts.push(event);
      continue;
    }
    // exec 的内部命令可能执行成功却未向模型输出。只认原样或 JSON 转义后完整返回的命令输出。
    const raw = rawOutput(event);
    for (const [text, command] of commands) {
      if (!command) continue;
      if (!raw.includes(text) && !raw.includes(JSON.stringify(text).slice(1, -1))) continue;
      receipts.push({ ...command, ref: event.ref, raw: event.raw });
    }
  }
  return receipts.map((event) => ({ ...event, workspace: work, packageRoot }));
}

function align(subject, plan, group, actor, expected) {
  const { home, work } = JSON.parse(fs.readFileSync(inside(subject, 'site.json'), 'utf8'));
  const product = plan.products[group];
  const packageRoot = join(home, '.codex/plugins/cache/praxis/praxis', product.version);
  const history = sessionLog(subject, actor).filter(
    (event) => !event.raw.payload?.thread_id || event.raw.payload.thread_id === actor,
  );
  const events = delivered(history, packageRoot, work);
  const matches = new Map();
  const receipts = [];
  const version = product.digest;
  for (const section of expected) {
    const { path, heading, body } = section;
    const key = path + '#' + heading;
    const evidence = sectionEvidence(events, { path, heading, body, version }, version);
    for (const [event, refs] of evidence.receipts) {
      receipts.push({ key, refs });
      // 跨返回的连续补读可证明实收，不能当作同一条工具原文做替换。
      if (refs.length !== 1 || matches.has(key)) continue;
      const raw = rawOutput(event);
      for (const [numbered, escaped] of [
        [false, false],
        [true, false],
        [false, true],
        [true, true],
      ]) {
        const baseline = display(section, true, numbered, escaped);
        const plain = display(section, false, numbered, escaped);
        const original = group === 'stable' ? baseline : plain;
        const offset = raw.indexOf(original);
        if (offset < 0 || raw.lastIndexOf(original) !== offset) continue;
        matches.set(key, { line: event.ref, raw, offset, baseline, plain, original });
        break;
      }
    }
  }
  return { matches, receipts, events, history, work };
}

// 只把可回查的序号、小节及项目内文件交给同一位盲核者，不转发命令、路径前缀或日志原文。
export function workEvidence(subject, plan, slot, actor, files, seed) {
  const expected = sections(plan.products);
  const { receipts, events, history, work } = align(subject, plan, slot.group, actor, expected);
  const names = [...new Set([...files.keys(), ...seed.keys()])];
  const changed =
    slot.direction === 'generation'
      ? names.filter((name) => seed.get(name) !== files.get(name))
      : [];
  const writes = [];
  const inspections = [];
  const lookups = [];
  for (const event of writeEvidence(history)) {
    if (typeof event.result !== 'string') continue;
    const changes = fileChanges(event);
    const targets = names.filter((name) =>
      changes.some((c) => samePath(c.file, name, { ...event, workspace: work })),
    );
    const cmd = event.call?.args?.cmd ?? '';
    // 复合重定向只标可能写入，不能忽略时序，也不能据此证明写入成功。
    const uncertain =
      event.uncertainWrite || (!changes.length && /(?:^|[;&\n])\s*cat\s*>>?\s*\S/.test(cmd));
    if (changes.length || uncertain)
      writes.push({
        at: event.call.ref,
        end: event.ref,
        files: targets,
        uncertain: !!uncertain || !targets.length || !event.success,
      });
    // 只列工具与操作线索。退出状态属于整条命令，包含失败和未回传的内部命令。
    const operations = cmd
      .split('<<')[0]
      .match(
        /\b(?:rg|grep|find|git|npm-cli\.js|npm|pnpm|cargo|node|python3?)\b(?:\s+(?:--test|--check|--version|ci|run build|build|test|diff|status)\b)?/g,
      );
    if (operations)
      lookups.push({
        at: event.call.ref,
        end: event.ref,
        operations: [...new Set(operations)],
        success: event.success,
      });
  }
  for (const event of events) {
    if (!event.success) continue;
    const output = visibleText(event)
      .replace(/^(?:[^:\n]+:)?[ \t]*\d+\t/gm, '')
      .trimEnd();
    if (!output) continue;
    const local = { ...event, packageRoot: undefined };
    for (const [name, source] of files) {
      if (!source.trim()) continue;
      const full = ('\n' + output + '\n').includes('\n' + source.trimEnd() + '\n');
      if (!reads(local, name) && !(full && event.result.includes(name))) continue;
      // 部分回传只接受可唯一定位的连续原文。同文的其他消费者不能补位。
      let lines = 'all';
      if (!full) {
        const text = '\n' + source + '\n',
          part = '\n' + output + '\n';
        const offset = text.indexOf(part);
        if (offset < 0 || offset !== text.lastIndexOf(part)) continue;
        const first = text.slice(0, offset).split('\n').length;
        lines = [first, first + output.split('\n').length - 1];
      }
      inspections.push({ at: event.call.ref, end: event.ref, file: name, lines });
    }
  }
  const titles = new Map(
    expected.map(({ path, heading, body }) => [
      path + '#' + heading,
      [
        basename(path, '.md') + '/' + heading.replace(/^#+ /, ''),
        body.match(/^\*\*([^*\n]+)\*\*/)?.[1],
      ]
        .filter(Boolean)
        .join(' '),
    ]),
  );
  const deliveries = Map.groupBy(receipts, (r) => r.refs.join(','));
  return {
    receipts: [...deliveries.values()].map((group) => ({
      refs: group[0].refs,
      sections: group.map(({ key }) => titles.get(key)),
    })),
    changed,
    writes,
    inspections,
    lookups,
  };
}

export function compareReadings(dir, plan, sides) {
  const expected = sections(plan.products);
  const [stable, candidate] = sides.map(({ position, group, usage }) =>
    align(taskDirectory(dir, { position }), plan, group, usage[0].session, expected),
  );
  const shared = [...stable.matches.keys()].filter((key) => candidate.matches.has(key));
  const result = { shared, tokenizer: 'o200k_base', vocabularyDigest };
  const texts = [];
  for (const [name, side] of Object.entries({ stable, candidate })) {
    const paired = shared.map((key) => side.matches.get(key));
    const lines = [];
    for (const [line, matches] of Map.groupBy(paired, (item) => item.line)) {
      // 同一返回中的所有替换一起分词，保留周边文本、显示空白和转义带来的边界差异。
      const { raw } = matches[0];
      let cursor = 0;
      let baseline = '';
      let plain = '';
      for (const item of matches.sort((a, b) => a.offset - b.offset)) {
        assert(item.offset >= cursor, '对齐正文重叠');
        const prefix = raw.slice(cursor, item.offset);
        baseline += prefix + item.baseline;
        plain += prefix + item.plain;
        cursor = item.offset + item.original.length;
      }
      lines.push({ line, index: texts.length });
      texts.push(baseline + raw.slice(cursor), plain + raw.slice(cursor));
    }
    result[name] = { receipts: side.receipts, lines, net: null };
  }
  if (!texts.length) return result;
  const counts = tokenize(plan.measurement.vocabulary, texts);
  for (const side of [result.stable, result.candidate]) {
    side.lines = side.lines.map(({ line, index }) => ({
      line,
      baseline: counts[index],
      candidate: counts[index + 1],
    }));
    side.net = side.lines.reduce((sum, row) => sum + row.baseline - row.candidate, 0);
  }
  return result;
}

// 只算已核实对照的受测实耗。两侧文本替换差不能证明同等工作。
export function guidanceSavings(contrasts, formula) {
  const groups = Map.groupBy(contrasts, (pair) => pair.group);
  const reductions = [];
  function summarize(direction) {
    const threshold = formula[direction];
    const medians = {};
    const savings = [];
    let positiveLimit = projects.length;
    for (const project of projects) {
      const deltas = [];
      for (const repeat of [1, 2, 3]) {
        const rows = groups.get([project, direction, repeat].join('/'));
        const { uncachedInputSaved, guidance } = rows?.length === 1 ? rows[0] : {};
        if (Number.isSafeInteger(uncachedInputSaved)) deltas.push(uncachedInputSaved);
        for (const side of ['stable', 'candidate']) {
          const net = guidance?.[side]?.net;
          reductions.push(guidance?.shared?.length && Number.isSafeInteger(net) ? net > 0 : null);
        }
      }
      // 已有两对非正，第三对再大也无法让三轮中位数为正。
      if (deltas.filter((n) => n <= 0).length >= 2) positiveLimit--;
      if (deltas.length === 3) medians[project] = deltas.sort((a, b) => a - b)[1];
      savings.push(...deltas);
    }
    const stats = { threshold, pairs: savings.length, medians, positiveLimit };
    const enoughProjects = positiveLimit >= 3;
    if (savings.length !== projects.length * 3)
      return { ...stats, met: enoughProjects ? null : false };
    const sorted = Object.values(medians).sort((a, b) => a - b);
    const median = (sorted[1] + sorted[2]) / 2;
    const total = savings.reduce((sum, n) => sum + n, 0);
    const withoutBest = total - Math.max(...savings);
    const met = median >= threshold && total > 0 && enoughProjects && withoutBest > 0;
    return { ...stats, median, total, positiveProjects: positiveLimit, withoutBest, met };
  }
  const generation = summarize('generation');
  const review = summarize('review');
  function all(values) {
    if (values.includes(false)) return false;
    return values.includes(null) ? null : true;
  }
  return {
    generation,
    review,
    numericMet: all([generation.met, review.met]),
    textReduced: all(reductions),
    workVerified:
      generation.pairs === projects.length * 3 &&
      review.pairs === projects.length * 3 &&
      contrasts.every((pair) => pair.workVerified === true),
  };
}
