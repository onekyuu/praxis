import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { loadRun } from './logs.mjs';
import { renderProcess } from './process.mjs';
import { renderUsage } from './usage.mjs';

function validate(manifest) {
  if (!['codex', 'claude'].includes(manifest.host) || !manifest.version || !manifest.root) {
    throw new Error('清单须含 host（codex 或 claude）、version 和 root。');
  }
  const start = Date.parse(manifest.start);
  const end = manifest.end == null ? Infinity : Date.parse(manifest.end);
  if (!Number.isFinite(start) || Number.isNaN(end) || end < start)
    throw new Error('清单的起止时间无效。');
  if (!Array.isArray(manifest.modules) || manifest.modules.some((module) => !module?.path)) {
    throw new Error('清单 modules 须列出各模块的 path。');
  }
  for (const module of manifest.modules) {
    module.clauses ??= [];
    module.version ??= '未知';
  }
}

async function main([input, output, ...extra]) {
  if (!input || !output || extra.length) {
    throw new Error('用法：node report.mjs <本场清单.json> <输出目录>');
  }
  const manifest = JSON.parse(await readFile(input, 'utf8'));
  validate(manifest);
  const dir = dirname(resolve(input));
  const run = await loadRun(manifest, dir);
  const scoped = run.events.filter((event) => !event.baseline);
  const sessions = new Map();
  for (const event of scoped) {
    const first = sessions.get(event.actor)?.first ?? event;
    sessions.set(event.actor, { first, last: event });
  }
  const footer = [
    '',
    '## 本场边界',
    '',
    `清单区间 · ${manifest.start} → ${manifest.end ?? '按根会话结束事件'}`,
    ...Array.from(
      sessions,
      ([actor, { first, last }]) =>
        `- ${actor === manifest.root ? '根会话' : '子会话'} ${actor} · ${first.time} → ${last.time} · ${first.ref} → ${last.ref}`,
    ),
  ];
  const usageReport = renderUsage(manifest, run) + footer.join('\n') + '\n';
  if (run.gaps.length) footer.push('', '### 证据缺口', '', ...run.gaps.map((gap) => '- ' + gap));
  if (manifest.workspaceSnapshots) {
    const ref = manifest.workspaceSnapshots;
    let conclusion = '未知（缺少可比较的本场快照）';
    try {
      const snapshots = JSON.parse(await readFile(resolve(dir, ref), 'utf8'));
      const valid = (value) =>
        value &&
        typeof value.index === 'string' &&
        value.index &&
        value.files &&
        typeof value.files === 'object' &&
        !Array.isArray(value.files) &&
        Object.values(value.files).every((hash) => typeof hash === 'string' && hash);
      if (
        snapshots.root === manifest.root &&
        snapshots.workspace === manifest.workspace &&
        Date.parse(snapshots.start) === Date.parse(manifest.start) &&
        Date.parse(snapshots.end) === Date.parse(manifest.end) &&
        valid(snapshots.before) &&
        valid(snapshots.after)
      ) {
        conclusion =
          snapshots.before.index === snapshots.after.index &&
          isDeepStrictEqual(snapshots.before.files, snapshots.after.files)
            ? '最终无差异'
            : '最终有差异';
      }
    } catch (error) {
      conclusion += ' · ' + error.message;
    }
    footer.push('', '工作区快照 · ' + conclusion + ' · ' + ref + '（before / after）');
  }
  const processReport = renderProcess(manifest, run) + footer.join('\n') + '\n';
  const source = relative(resolve(output), resolve(input))
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  const sourceNote = `\n证据行号相对于[本场清单](<${source}>)所在目录。\n`;
  await mkdir(output, { recursive: true });
  await writeFile(join(output, 'process.md'), processReport + sourceNote);
  await writeFile(join(output, 'usage.md'), usageReport + sourceNote);
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
