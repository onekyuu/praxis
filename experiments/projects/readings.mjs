import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { isAbsolute } from 'node:path';
import { codexEvents } from '../evaluators/process/codex-logs.mjs';
import { fileChanges, message, sectionEvidence } from '../evaluators/process/event-evidence.mjs';
import { inside, scan, sha256 } from '../evaluators/source/snapshot.mjs';
import { taskDirectory } from './checkpoint.mjs';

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
    const files = scan(source);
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

function delivered(events) {
  const commands = [];
  const receipts = [];
  for (const event of events) {
    if (
      event.raw.type === 'event_msg' &&
      event.call?.name === 'exec_command' &&
      event.success &&
      event.result?.trim()
    )
      commands.push(event);
    if (event.raw.type !== 'response_item' || typeof event.result !== 'string') continue;
    if (event.call.name !== 'exec') {
      receipts.push(event);
      continue;
    }
    // exec 的内部命令可能执行成功却未向模型输出。只认原样或 JSON 转义后完整返回的命令输出。
    const raw = rawOutput(event);
    for (const command of commands) {
      const text = command.result.trimEnd();
      if (!raw.includes(text) && !raw.includes(JSON.stringify(text).slice(1, -1))) continue;
      receipts.push({ ...command, ref: event.ref, raw: event.raw });
    }
  }
  return receipts;
}

function align(dir, plan, sample, expected) {
  const { position, group, usage } = sample;
  const events = delivered(sessionLog(taskDirectory(dir, { position }), usage[0].session));
  const matches = new Map();
  const receipts = [];
  const version = plan.products[group].digest;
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
  return { matches, receipts };
}

export function compareReadings(dir, plan, sides) {
  const expected = sections(plan.products);
  const [stable, candidate] = sides.map((side) => align(dir, plan, side, expected));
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
