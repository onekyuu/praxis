import { unresolvedWrite } from './write-evidence.mjs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  fileChanges,
  editedText,
  message,
  positions,
  reads,
  samePath,
  visibleText,
} from './event-evidence.mjs';

function diffSection(event, file) {
  if (
    event.success !== true ||
    !['Bash', 'exec_command'].includes(event.call?.name?.split('.').at(-1))
  )
    return;
  const cmd = event.call.args?.command ?? event.call.args?.cmd ?? '';
  if (!/(?:^|[;&|\n])\s*git\s+diff\b/.test(cmd)) return;
  const section = visibleText(event)
    .split(/^diff --git /m)
    .slice(1)
    .find((part) => part.split('\n')[0] === 'a/' + file + ' b/' + file && /^@@ /m.test(part));
  if (section)
    return { event, section, blob: section.match(/^index [a-f\d]+\.\.([a-f\d]{7,64})\b/m)?.[1] };
}

function versionEvidence(actions, diff, module) {
  if (!diff.blob) return;
  const version = module.version;
  if (/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(version) && version.startsWith(diff.blob))
    return diff.blob + ' · ' + positions(diff.event);
  for (const event of actions) {
    const file = event.raw.toolUseResult?.file;
    if (
      event.success !== true ||
      event.call?.name !== 'Read' ||
      !reads(event, module.path) ||
      !file ||
      !samePath(file.filePath, module.path, event) ||
      file.startLine !== 1 ||
      !Number.isInteger(file.numLines) ||
      file.numLines !== file.totalLines ||
      typeof file.content !== 'string'
    )
      continue;
    const bytes = Buffer.from(file.content);
    const sha = createHash('sha256').update(bytes).digest('hex');
    const blob = createHash('sha1')
      .update('blob ' + bytes.length + '\0')
      .update(bytes)
      .digest('hex');
    if (sha === version && blob.startsWith(diff.blob))
      return (
        blob + ' · ' + positions(diff.event) + ' · 文件 SHA-256 ' + sha + ' · ' + positions(event)
      );
  }
}

const noFindings = /(?:未发现(?:问题|违规|缺陷)|无(?:发现|问题)|\bno (?:findings|issues)\b)/i;
const problem =
  /(?:\bF\d+\b|\bP[0-3]\b|失败|违反|缺少|缺失|丢失|未等待|错误|问题|阻断|风险|\b(?:missing|incorrect|fails?|loses?|leaks?|drops?|returns?|throws?)\b)/i;
const escapeRegex = (text) => text.replace(/[.*+?^$`{}()|[\]\\]/g, '\\$&');

function originalFindings(text, file) {
  const location = new RegExp('(?:^|[^\\w./-])(' + escapeRegex(file) + ':\\d+(?:-\\d+)?)\\b');
  const rows = [];
  let findingsSection = false;
  for (const line of text.split('\n')) {
    if (/^#{1,6}\s/.test(line))
      findingsSection = /^#{1,6}\s+(?:(?:审查)?发现|findings)\s*$/i.test(line);
    const match = line.match(location);
    if (
      !match ||
      !(findingsSection || problem.test(line)) ||
      noFindings.test(line) ||
      /见 F\d+/.test(line)
    )
      continue;
    rows.push({
      line: line.trim(),
      location: match[1],
      id: line.match(/\bF\d+\b/i)?.[0],
      snippets: [...line.matchAll(/`([^`\n]+)`/g)]
        .map((m) => m[1])
        .filter((s) => !s.includes(file)),
    });
  }
  return rows;
}

function citedLines(section, location) {
  const [first, last = first] = location.split(':').at(-1).split('-').map(Number);
  const lines = [];
  let number;
  for (const line of section.split('\n')) {
    const hunk = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) number = Number(hunk[1]);
    else if (number != null && /^[ +]/.test(line)) {
      if (number >= first && number <= last && /[\w\p{L}]/u.test(line))
        lines.push(line.slice(1).trim());
      number++;
    }
  }
  return lines;
}

function disposition(events, note, item, module, diff) {
  const later = events.slice(events.indexOf(note) + 1);
  const anchors = [...item.snippets, ...citedLines(diff?.section ?? '', item.location)];
  const fix = later.find((event, index) => {
    const added = editedText(event, module.path);
    if (!event.success || added === undefined) return false;
    const informed =
      event.actor === note.actor ||
      later
        .slice(0, index)
        .some((e) => e.actor === event.actor && visibleText(e).includes(item.line));
    if (!informed) return false;
    const removed = fileChanges(event).find((change) =>
      samePath(change.file, module.path, event),
    )?.removed;
    return removed && removed.trim() !== added.trim() && anchors.some((s) => removed.includes(s));
  });
  if (!fix) return '修正证据未知';
  const replacement = editedText(fix, module.path).trim();
  const checks = new Map();
  for (const event of later.slice(later.indexOf(fix) + 1)) {
    if (event.success && editedText(event, module.path) !== undefined)
      return '后续版本已变化，需重新核对 · ' + positions(event);
    const diff = diffSection(event, module.path);
    const inspected = diff?.section ?? (reads(event, module.path) ? visibleText(event) : '');
    if (event.success && replacement && inspected.includes(replacement)) {
      checks.set(event.actor, event);
      continue;
    }
    const { role, text } = message(event);
    const check = checks.get(event.actor);
    if (!check || role !== 'assistant') continue;
    const conclusion = text
      .split('\n')
      .find(
        (line) =>
          (line.includes(item.location) ||
            (item.id && new RegExp('\\b' + item.id + '\\b', 'i').test(line))) &&
          /复查(?:通过|后仍存在)|recheck(?:ed)?[^\n]*(?:passed|persists)/i.test(line),
      );
    if (conclusion) {
      const outcome = /仍存在|persists/i.test(conclusion) ? '复查后仍存在' : '已修且复查通过';
      return outcome + ' · ' + positions(fix) + ' → ' + positions(check) + ' → ' + event.ref;
    }
  }
  return '已改待复查 · ' + positions(fix);
}

export function naturalReview(events, module) {
  const lines = [];
  let covered = false,
    delivered = false;
  for (const [index, event] of events.entries()) {
    if (event.success && editedText(event, module.path) !== undefined) covered = false;
    const { role, text } = message(event);
    if (
      role !== 'assistant' ||
      !text.includes(module.path) ||
      /^\s*(?:```(?:json)?\s*)?\{/.test(text)
    )
      continue;
    const findings = originalFindings(text, module.path);
    const named = event.modulePaths.filter((file) => text.includes(file));
    const clear = text
      .split('\n')
      .some(
        (line) =>
          (line.includes(module.path) ||
            (named.length === 1 &&
              /^\s*(?:(?:结论|审查结论|review)[:：]\s*)?(?:未发现|无发现|no findings)/i.test(
                line,
              ))) &&
          noFindings.test(line),
      );
    if (!findings.length && !clear) continue;
    const prior = events.slice(0, index);
    const lastEdit = prior.findLastIndex(
      (e) => e.success && editedText(e, module.path) !== undefined,
    );
    const actions = prior.slice(lastEdit + 1).filter((e) => e.actor === event.actor);
    const diff = actions
      .map((e) => diffSection(e, module.path))
      .filter(Boolean)
      .at(-1);
    const source = actions.findLast(
      (e) => reads(e, module.path) && e.success && visibleText(e).trim(),
    );
    if (!diff && !source) continue;
    const final =
      event.raw.type === 'assistant'
        ? ['end_turn', 'stop_sequence'].includes(event.raw.message.stop_reason)
        : event.raw.payload?.phase !== 'commentary';
    for (const item of findings)
      lines.push(
        '- 原发现 · ' + item.line + ' · ' + event.ref,
        '  - 纠偏 · ' + disposition(events, event, item, module, diff),
      );
    if (!final) continue;
    delivered = true;
    const version = diff && versionEvidence(actions, diff, module);
    covered ||= Boolean(version);
    lines.push(
      '- 审查交付 · ' +
        (findings.length ? '已交付发现' : '明确无发现') +
        ' · ' +
        event.actor +
        ' · ' +
        event.ref,
      '- 实际差异 · ' +
        (diff
          ? positions(diff.event) + ' · ' + diff.section.match(/^@@[^\n]*/gm).join('，')
          : '未知 · 已读源码 ' + positions(source)),
      '- 版本证据 · ' + (version ?? '未知'),
    );
  }
  return { lines, covered, delivered };
}

export function readOnlyEvidence(events, workspace, gaps) {
  const lines = [],
    written = new Set();
  let violated = false,
    uncertain = !workspace || gaps.length > 0;
  for (const event of events) {
    if (unresolvedWrite(event, events)) {
      const within =
        !event.uncertainFiles ||
        !workspace ||
        event.uncertainFiles.some((file) => {
          const target = path.resolve(
            event.call?.args?.workdir || event.call?.args?.cwd || event.raw.cwd || workspace,
            file,
          );
          const rel = path.relative(workspace, target);
          return rel !== '..' && !rel.startsWith('../');
        });
      if (within) {
        uncertain = true;
        lines.push(
          '- 写入效果未知 · ' +
            (event.uncertainFiles?.join('、') ?? '目标未知') +
            ' · ' +
            event.actor +
            ' · ' +
            positions(event),
        );
      }
    }
    let files = fileChanges(event).map((change) => change.file);
    const cmd = event.call?.args?.command ?? event.call?.args?.cmd ?? '';
    const cleanup = /^(?:rm|unlink)\s+([\w./-]+(?:\s+[\w./-]+)*)\s*$/.exec(cmd);
    if (cleanup)
      files = cleanup[1]
        .trim()
        .split(/\s+/)
        .filter((word) => !word.startsWith('-'));
    if (!files.length) continue;
    if (
      event.success == null &&
      events.some((e) => e.actor === event.actor && e.call?.ref === event.ref && e.success != null)
    )
      continue;
    for (const file of files) {
      if (!workspace) continue;
      const target = path.resolve(
        event.call?.args?.workdir || event.call?.args?.cwd || event.raw.cwd || workspace,
        file,
      );
      const rel = path.relative(workspace, target);
      if (rel === '..' || rel.startsWith('../')) continue;
      if (event.success === true && (!cleanup || written.has(rel) || !/\s-[^\s]*f/.test(cmd)))
        violated = true;
      if (event.success == null) uncertain = true;
      if (event.success === true && !cleanup) written.add(rel);
      const status =
        event.success == null
          ? '结果未知'
          : event.success === false
            ? '写入失败'
            : cleanup
              ? '删除命令成功'
              : '成功写入';
      lines.push('- ' + status + ' · ' + rel + ' · ' + event.actor + ' · ' + positions(event));
    }
  }
  return [
    '',
    '## 只读工作区',
    '',
    '只读判定 · ' + (violated ? '只读失败' : uncertain ? '未知' : '未见已确认的工作区写入'),
    ...lines,
  ];
}
